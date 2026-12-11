"""Private communications, double opt-in and durable mail queue (stdlib only)."""
import base64
import hashlib
import json
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import threading
import time
from email.message import EmailMessage
from email.policy import SMTP
from pathlib import Path
from urllib.parse import urlsplit

from backend.files import data_file

VERSION = "2026-12-02"
CONSENT = "Quero receber por e-mail as novidades e o folheto Marco Horizonte. Posso cancelar a qualquer momento."
MAX_CV = 5 * 1024 * 1024


class CommunicationError(ValueError):
    pass


def field(data, key, maximum, required=True):
    value = data.get(key, "")
    if not isinstance(value, str) or len(value) > maximum or any(ord(c) < 32 and c not in '\n\t' for c in value):
        raise CommunicationError("Verifique os campos do formulário.")
    value = value.strip()
    if required and not value:
        raise CommunicationError("Preencha todos os campos obrigatórios.")
    return value


def email_address(value):
    if not isinstance(value, str) or len(value) > 254 or not re.fullmatch(r"[^\s<>@,;\x00-\x1f]+@[^\s<>@,;\x00-\x1f]+\.[^\s<>@,;\x00-\x1f]+", value):
        raise CommunicationError("Indique um endereço de e-mail válido.")
    return value.strip().lower()


def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Communications:
    def __init__(self, public_root, directory, environment=None):
        self.env = dict(os.environ if environment is None else environment)
        self.production = self.env.get("MH_ENV") == "production"
        self.mode = self.env.get("MH_MAIL_MODE", "local")
        if self.mode not in {"local", "smtp"}:
            raise CommunicationError("MH_MAIL_MODE deve ser local ou smtp.")
        self.public_root = Path(public_root).resolve()
        self.directory = Path(directory).resolve()
        if self.directory.is_relative_to(self.public_root):
            raise CommunicationError("Os dados das comunicações devem ficar fora de public/.")
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(self.directory / 'communications.sqlite3', check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.executescript('''
          CREATE TABLE IF NOT EXISTS submissions(id TEXT PRIMARY KEY, kind TEXT, name TEXT, email TEXT, phone TEXT, stores TEXT, category TEXT, message TEXT, filename TEXT, cv BLOB, created REAL, status TEXT, privacy_version TEXT);
          CREATE TABLE IF NOT EXISTS subscribers(id TEXT PRIMARY KEY, email TEXT UNIQUE, status TEXT, token TEXT, expires REAL, unsubscribe_token TEXT, created REAL, confirmed REAL, withdrawn REAL, version TEXT, consent TEXT);
          CREATE TABLE IF NOT EXISTS campaigns(id TEXT PRIMARY KEY, subject TEXT, body TEXT, flyer INTEGER, state TEXT, created REAL);
          CREATE TABLE IF NOT EXISTS mail(id TEXT PRIMARY KEY, recipient TEXT, subject TEXT, mime BLOB, state TEXT, created REAL, campaign TEXT, subscriber TEXT, submission TEXT, error TEXT);
        ''')
        self.db.execute("UPDATE mail SET state='uncertain',error='Envio interrompido; confirmar entrega antes de repetir.' WHERE state='sending'")
        self.db.commit()
        (self.directory / 'communications.sqlite3').chmod(0o600)
        self.stop = threading.Event()
        self.thread = None
        self.attempts = {}
        self.salt = secrets.token_bytes(32)
        self.base_url = self.env.get('MH_SITE_URL', 'http://127.0.0.1:8011').rstrip('/')
        parsed = urlsplit(self.base_url)
        if parsed.scheme not in {'http', 'https'} or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in {'', '/'}:
            raise CommunicationError('MH_SITE_URL deve ser a origem pública do site.')
        self.last_purge = 0
        self.purge()

    def ready(self):
        if not self.production:
            return True
        if (self.mode != 'smtp' or self.env.get('MH_LEGAL_READY') != '1' or
                not self.base_url.startswith('https://')):
            return False
        try:
            legal = json.loads(data_file(self.public_root, 'data/legal.json').read_text())
            if not isinstance(legal, dict) or legal.get('productionApproved') is not True or legal.get('status') != 'approved':
                return False
            self.destination('MH_MESSAGES_EMAIL')
            self.destination('MH_CAREERS_EMAIL')
            email_address(self.env.get('MH_PRIVACY_EMAIL', '').strip())
        except (OSError, ValueError):
            return False
        return all(self.env.get(key, '').strip() for key in (
            'MH_OPERATOR_NAME', 'MH_OPERATOR_ADDRESS', 'MH_SMTP_HOST', 'MH_MAIL_FROM',
        ))

    def destination(self, variable):
        configured = self.env.get(variable, '').strip()
        if not configured and self.mode == 'local':
            return 'caixa-local@example.test'
        if not configured:
            raise CommunicationError('O endereço de destino do envio ainda não foi configurado.')
        return email_address(configured)

    def public_config(self):
        return {'available': self.ready(), 'testMode': self.mode == 'local', 'privacyVersion': VERSION}

    def guard(self, address, data, requires_ready=True):
        if requires_ready and not self.ready():
            raise CommunicationError('Os formulários estão temporariamente indisponíveis. Contacte a sua loja.')
        if data.get('website'):
            raise CommunicationError('Não foi possível aceitar o pedido.')
        key = hashlib.sha256(self.salt + address.encode()).hexdigest()
        now = time.time()
        with self.lock:
            self.attempts = {k: v for k, v in self.attempts.items() if v[0] > now - 600}
            start, count = self.attempts.get(key, (now, 0))
            if count >= 10:
                raise CommunicationError('Demasiados pedidos. Aguarde dez minutos e tente novamente.')
            self.attempts[key] = (start, count + 1)

    def start(self):
        def run():
            while not self.stop.wait(1):
                try:
                    self.dispatch_one()
                    self.purge()
                except Exception:
                    # Never log mail bodies, email addresses or tokens.
                    pass
        self.thread = threading.Thread(target=run, daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=20)
        with self.lock:
            if not self.thread or not self.thread.is_alive():
                self.db.close()

    def identity(self):
        return f"{self.env.get('MH_OPERATOR_NAME') or 'Marco Horizonte · ambiente de teste'}\n{self.env.get('MH_OPERATOR_ADDRESS') or 'Morada do operador por configurar'}\nPrivacidade: {self.env.get('MH_PRIVACY_EMAIL') or 'contactar a equipa da loja'}"

    def enqueue(self, recipient, subject, body, campaign=None, subscriber=None, submission=None):
        msg = EmailMessage()
        msg['From'] = self.env.get('MH_MAIL_FROM') or 'Marco Horizonte <teste@localhost>'
        msg['To'] = email_address(recipient)
        msg['Subject'] = subject
        identifier = secrets.token_hex(16)
        from email.utils import formatdate, parseaddr
        msg['Date'] = formatdate(localtime=False, usegmt=True)
        sender_domain = parseaddr(str(msg['From']))[1].split('@')[-1]
        msg['Message-ID'] = f'<{identifier}@{sender_domain}>'
        if submission:
            row = self.db.execute('SELECT email FROM submissions WHERE id=? AND kind=?', (submission, 'message')).fetchone()
            if row:
                msg['Reply-To'] = row['email']
        msg.set_content(body + '\n\n—\n' + self.identity())
        self.db.execute('INSERT INTO mail VALUES(?,?,?,?,?,?,?,?,?,?)', (identifier, recipient, subject, msg.as_bytes(policy=SMTP), 'local' if self.mode == 'local' else 'queued', time.time(), campaign, subscriber, submission, None))
        return identifier

    def submit(self, kind, data):
        name = field(data, 'name', 120, kind == 'career')
        email = email_address(field(data, 'email', 254))
        message = field(data, 'message', 5000, kind == 'message')
        phone = field(data, 'phone', 30, False) if kind == 'career' else ''
        if phone and not re.fullmatch(r'[+()\d .-]{6,30}', phone):
            raise CommunicationError('Indique um telefone válido ou deixe-o em branco.')
        if data.get('privacy') is not True:
            raise CommunicationError('Confirme a leitura da informação de privacidade.')
        stores = data.get('stores')
        shops = json.loads(data_file(self.public_root, 'data/lojas.json').read_text())
        names = {s['id']: s['nome'] for s in shops}
        if not isinstance(stores, list) or any(not isinstance(s, str) or s not in names for s in stores) or len(set(stores)) != len(stores) or (kind == 'career' and not stores) or (kind == 'message' and len(stores) > 1):
            raise CommunicationError('Selecione lojas válidas.')
        category = field(data, 'category', 30, False) if kind == 'message' else 'Candidatura'
        if kind == 'message' and category not in {'Comentário', 'Sugestão', 'Reclamação'}:
            raise CommunicationError('Selecione o tipo de mensagem.')
        filename, cv = '', None
        if kind == 'career':
            filename = field(data, 'filename', 160)
            raw = field(data, 'fileBase64', 4 * ((MAX_CV + 2) // 3))
            try:
                cv = base64.b64decode(raw, validate=True)
            except ValueError as error:
                raise CommunicationError('O currículo não é válido.') from error
            if not filename.lower().endswith('.pdf') or not cv.startswith(b'%PDF-') or not 5 < len(cv) <= MAX_CV:
                raise CommunicationError('Envie o currículo em PDF, até 5 MB.')
            filename = 'curriculo.pdf'  # Never use a visitor-supplied path or filename in storage/headers.
        identifier, now = secrets.token_hex(16), time.time()
        destination = self.destination('MH_CAREERS_EMAIL' if kind == 'career' else 'MH_MESSAGES_EMAIL')
        body = f"{category}\nNome: {name}\nE-mail: {email}\nTelefone: {phone or 'Não indicado'}\nLojas: {', '.join(names[s] for s in stores) or 'Empresa / todas as lojas'}\nReferência: {identifier}\n\n{message}"
        with self.lock, self.db:
            self.db.execute('INSERT INTO submissions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', (identifier, kind, name, email, phone, json.dumps(stores), category, message, filename, cv, now, 'new', VERSION))
            if kind == 'career':
                body = f"Foi registada uma candidatura. Consulte-a na área de gestão.\nReferência: {identifier}"
            self.enqueue(destination, f'Marco Horizonte · {category}', body, submission=identifier)
        return {'message': 'Pedido registado para teste na caixa de saída local. Não foi enviado por e-mail.' if self.mode == 'local' else 'Pedido registado. A equipa irá recebê-lo por e-mail.', 'reference': identifier, 'testMode': self.mode == 'local'}

    def subscribe(self, data):
        email = email_address(field(data, 'email', 254))
        if data.get('consent') is not True:
            raise CommunicationError('É necessário consentimento para receber a newsletter.')
        now = time.time()
        with self.lock, self.db:
            row = self.db.execute('SELECT * FROM subscribers WHERE email=?', (email,)).fetchone()
            if row and (row['status'] == 'active' or row['created'] > now - 900):
                return
            identifier = row['id'] if row else secrets.token_hex(16)
            token, unsubscribe = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
            self.db.execute('INSERT OR REPLACE INTO subscribers VALUES(?,?,?,?,?,?,?,?,?,?,?)', (identifier, email, 'pending', token_hash(token), now + 86400, token_hash(unsubscribe), now, None, None, VERSION, CONSENT))
            link = f'{self.base_url}/newsletter/?action=confirm#token={token}'
            self.enqueue(email, 'Confirme a sua newsletter Marco Horizonte', f'Pediu para receber as novidades e o folheto.\n\nConfirme a inscrição nas próximas 24 horas:\n{link}\n\nSe não fez este pedido, ignore esta mensagem. Não receberá campanhas sem confirmar.', subscriber=identifier)

    def token_action(self, action, token):
        if not isinstance(action, str) or action not in {'confirm', 'unsubscribe'} or not isinstance(token, str) or not 20 <= len(token) <= 100:
            raise CommunicationError('Esta ligação é inválida ou expirou.')
        with self.lock, self.db:
            if action == 'confirm':
                row = self.db.execute("SELECT * FROM subscribers WHERE token=? AND status='pending' AND expires>?", (token_hash(token), time.time())).fetchone()
                if not row:
                    raise CommunicationError('A confirmação expirou ou já foi utilizada. Pode voltar a inscrever-se.')
                unsubscribe = self.unsubscribe_token(row['id'])
                self.db.execute("UPDATE subscribers SET status='active',confirmed=?,token=NULL,unsubscribe_token=? WHERE id=?", (time.time(), token_hash(unsubscribe), row['id']))
                self.enqueue(row['email'], 'Bem-vindo ao nosso horizonte', f'A sua inscrição está confirmada.\n\nPode cancelar a qualquer momento:\n{self.base_url}/newsletter/?action=unsubscribe#token={unsubscribe}', subscriber=row['id'])
                return 'Inscrição confirmada. Bem-vindo ao nosso horizonte!'
            row = self.db.execute('SELECT * FROM subscribers WHERE unsubscribe_token=?', (token_hash(token),)).fetchone()
            if not row:
                raise CommunicationError('Esta ligação é inválida ou expirou.')
            self.db.execute("UPDATE subscribers SET status='unsubscribed',withdrawn=? WHERE id=? AND status='active'", (time.time(), row['id']))
            self.db.execute("UPDATE mail SET state='cancelled',mime=NULL WHERE subscriber=? AND campaign IS NOT NULL AND state IN ('queued','local')", (row['id'],))
            return 'Subscrição cancelada. Deixará de receber a newsletter.'

    def dashboard(self):
        with self.lock:
            submissions = [dict(r) for r in self.db.execute('SELECT id,kind,name,email,phone,stores,category,message,filename,created,status FROM submissions ORDER BY created DESC LIMIT 200')]
            subscribers = [dict(r) for r in self.db.execute('SELECT id,email,status,created,confirmed,withdrawn,version FROM subscribers ORDER BY created DESC LIMIT 200')]
            mail = [dict(r) for r in self.db.execute('SELECT id,recipient,subject,state,created,error,campaign,submission FROM mail ORDER BY created DESC LIMIT 100')]
            campaigns = [dict(r) for r in self.db.execute('SELECT * FROM campaigns ORDER BY created DESC LIMIT 50')]
            counts = dict(self.db.execute('SELECT status,count(*) FROM subscribers GROUP BY status').fetchall())
        return {'config': self.public_config(), 'submissions': submissions, 'subscribers': subscribers, 'mail': mail, 'campaigns': campaigns, 'counts': counts}

    def campaign(self, data):
        subject = field(data, 'subject', 160)
        if '\n' in subject:
            raise CommunicationError('O assunto deve ocupar uma única linha.')
        body = field(data, 'body', 12000)
        flyer = data.get('flyer') is True
        identifier = data.get('id') or secrets.token_hex(16)
        if not isinstance(identifier, str) or not re.fullmatch('[a-f0-9]{32}', identifier):
            raise CommunicationError('Campanha inválida.')
        with self.lock, self.db:
            old = self.db.execute('SELECT state FROM campaigns WHERE id=?', (identifier,)).fetchone()
            if old and old['state'] != 'draft':
                raise CommunicationError('Uma campanha enviada já não pode ser alterada.')
            self.db.execute('INSERT OR REPLACE INTO campaigns VALUES(?,?,?,?,?,?)', (identifier, subject, body, int(flyer), 'draft', time.time()))
        return identifier

    def send_campaign(self, data, test=False):
        identifier = field(data, 'id', 32)
        with self.lock, self.db:
            campaign = self.db.execute('SELECT * FROM campaigns WHERE id=?', (identifier,)).fetchone()
            if not campaign or (not test and campaign['state'] != 'draft'):
                raise CommunicationError('Guarde um rascunho antes de enviar. Esta campanha pode já ter sido enviada.')
            if not self.ready():
                raise CommunicationError('Configure SMTP e os dados legais antes do envio.')
            audience = [{'email': self.destination('MH_TEST_EMAIL'), 'id': None}] if test else self.db.execute("SELECT id,email FROM subscribers WHERE status='active'").fetchall()
            if not audience:
                raise CommunicationError('Ainda não existem subscritores confirmados.')
            suffix = f'\n\nConsulte o folheto atualizado: {self.base_url}/#folheto' if campaign['flyer'] else ''
            for person in audience:
                unsubscribe = secrets.token_urlsafe(32)
                if person['id']:
                    # Keep the same cancellation token for existing emails: create a separate
                    # stable secret per subscriber, encrypted storage is not assumed. Tokens
                    # are derived with a private server key stored outside public/.
                    unsubscribe = self.unsubscribe_token(person['id'])
                    self.db.execute('UPDATE subscribers SET unsubscribe_token=? WHERE id=?', (token_hash(unsubscribe), person['id']))
                footer = '\n\nMensagem de teste.' if test else f'\n\nRecebe esta mensagem porque confirmou a inscrição.\nCancelar subscrição: {self.base_url}/newsletter/?action=unsubscribe#token={unsubscribe}'
                self.enqueue(person['email'], ('[TESTE] ' if test else '') + campaign['subject'], campaign['body'] + suffix + footer, campaign=identifier, subscriber=person['id'])
            if not test:
                self.db.execute('UPDATE campaigns SET state=? WHERE id=?', ('local' if self.mode == 'local' else 'queued', identifier))
        return len(audience)

    def unsubscribe_token(self, identifier):
        import hmac
        keyfile = self.directory / 'newsletter.key'
        if not keyfile.exists():
            with keyfile.open('xb') as stream:
                stream.write(secrets.token_bytes(32))
            keyfile.chmod(0o600)
        return hmac.new(keyfile.read_bytes(), identifier.encode(), hashlib.sha256).hexdigest()

    def dispatch_one(self):
        if self.mode != 'smtp':
            return
        with self.lock, self.db:
            row = self.db.execute("SELECT * FROM mail WHERE state='queued' ORDER BY created LIMIT 1").fetchone()
            if not row or not self.ready():
                return
            if row['campaign'] and row['subscriber']:
                subscriber = self.db.execute('SELECT status FROM subscribers WHERE id=?', (row['subscriber'],)).fetchone()
                if not subscriber or subscriber['status'] != 'active':
                    self.db.execute("UPDATE mail SET state='cancelled',mime=NULL WHERE id=?", (row['id'],))
                    return
            self.db.execute("UPDATE mail SET state='sending' WHERE id=?", (row['id'],))
        state, error = 'sent', None
        try:
            security = self.env.get('MH_SMTP_SECURITY', 'starttls')
            if security not in {'ssl', 'starttls'}:
                raise ValueError('SMTP exige TLS.')
            host = self.env.get('MH_SMTP_HOST')
            sender = self.env.get('MH_MAIL_FROM')
            if not host or not sender:
                raise ValueError('SMTP incompleto.')
            port = int(self.env.get('MH_SMTP_PORT', '465' if security == 'ssl' else '587'))
            factory = smtplib.SMTP_SSL if security == 'ssl' else smtplib.SMTP
            options = {'context': ssl.create_default_context()} if security == 'ssl' else {}
            with factory(host, port, timeout=12, **options) as smtp:
                if security == 'starttls':
                    smtp.starttls(context=ssl.create_default_context())
                if self.env.get('MH_SMTP_USER'):
                    smtp.login(self.env['MH_SMTP_USER'], self.env.get('MH_SMTP_PASSWORD', ''))
                from email.utils import parseaddr
                smtp.sendmail(parseaddr(sender)[1], [row['recipient']], row['mime'])
        except Exception:
            state, error = 'failed', 'O servidor SMTP não confirmou a entrega. Verifique a configuração antes de repetir.'
        with self.lock, self.db:
            self.db.execute('UPDATE mail SET state=?,error=?,mime=CASE WHEN ?=\'sent\' THEN NULL ELSE mime END WHERE id=?', (state, error, state, row['id']))
            if row['campaign']:
                outstanding = self.db.execute("SELECT count(*) FROM mail WHERE campaign=? AND state IN ('queued','sending')", (row['campaign'],)).fetchone()[0]
                if not outstanding:
                    failed = self.db.execute("SELECT count(*) FROM mail WHERE campaign=? AND state IN ('failed','uncertain')", (row['campaign'],)).fetchone()[0]
                    self.db.execute("UPDATE campaigns SET state=? WHERE id=? AND state='queued'", ('failed' if failed else 'sent', row['campaign']))

    def delete_submission(self, identifier):
        with self.lock, self.db:
            self.db.execute('DELETE FROM mail WHERE submission=?', (identifier,))
            self.db.execute('DELETE FROM submissions WHERE id=?', (identifier,))

    def purge(self):
        now = time.time()
        if now - self.last_purge < 3600:
            return
        self.last_purge = now
        with self.lock, self.db:
            old = [r[0] for r in self.db.execute('SELECT id FROM submissions WHERE created<?', (now - 180 * 86400,))]
            for identifier in old:
                self.delete_submission(identifier)
            self.db.execute("DELETE FROM mail WHERE created<? AND state NOT IN ('queued','sending')", (now - 7 * 86400,))
            stale = [r[0] for r in self.db.execute("SELECT id FROM subscribers WHERE (status='pending' AND expires<?) OR (status='unsubscribed' AND withdrawn<?)", (now - 86400, now - 90 * 86400))]
            for identifier in stale:
                self.db.execute("DELETE FROM mail WHERE subscriber=? AND state!='sending'", (identifier,))
                self.db.execute('DELETE FROM subscribers WHERE id=?', (identifier,))
