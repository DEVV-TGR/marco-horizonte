"""Communications: persistence, consent, privacy, queue and HTTP access boundaries."""
import base64
import http.client
import json
import re
import tempfile
import threading
import time
import unittest
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs

from backend.communications import Communications, CommunicationError, MAX_CV
from server import create_server

ROOT = Path(__file__).resolve().parents[1] / 'public'


class CommunicationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.service = Communications(ROOT, self.tmp.name, {})

    def tearDown(self):
        self.service.close()
        self.tmp.cleanup()

    def token(self, subject, action):
        rows = self.service.db.execute('SELECT mime FROM mail WHERE subject=? ORDER BY created DESC', (subject,)).fetchall()
        body = BytesParser(policy=policy.default).parsebytes(rows[0][0]).get_body(preferencelist=('plain',)).get_content()
        link = next(x for x in re.findall(r'https?://\S+', body) if f'action={action}' in x)
        return parse_qs(urlsplit(link).fragment)['token'][0]

    def subscribe(self, email='subscriber@example.test'):
        self.service.subscribe({'email': email, 'consent': True})
        return self.token('Confirme a sua newsletter Marco Horizonte', 'confirm')

    def test_double_opt_in_single_use_expiry_and_stable_cancellation(self):
        with self.assertRaises(CommunicationError):
            self.service.subscribe({'email': 'person@example.test', 'consent': False})
        token = self.subscribe()
        self.assertEqual(self.service.dashboard()['counts'], {'pending': 1})
        campaign = self.service.campaign({'subject': 'Novidades', 'body': 'O novo folheto', 'flyer': True})
        with self.assertRaises(CommunicationError):
            self.service.send_campaign({'id': campaign})
        self.service.token_action('confirm', token)
        with self.assertRaises(CommunicationError):
            self.service.token_action('confirm', token)
        unsubscribe = self.token('Bem-vindo ao nosso horizonte', 'unsubscribe')
        self.assertEqual(self.service.send_campaign({'id': campaign}), 1)
        self.service.token_action('unsubscribe', unsubscribe)
        self.assertEqual(self.service.dashboard()['counts'], {'unsubscribed': 1})
        self.assertEqual(self.service.db.execute('SELECT state FROM mail WHERE campaign=?', (campaign,)).fetchone()[0], 'cancelled')
        # Repeating cancellation preserves the original withdrawal date.
        withdrawn = self.service.dashboard()['subscribers'][0]['withdrawn']
        self.service.token_action('unsubscribe', unsubscribe)
        self.assertEqual(self.service.dashboard()['subscribers'][0]['withdrawn'], withdrawn)
        with self.assertRaises(CommunicationError):
            self.service.send_campaign({'id': campaign})
        token = self.subscribe('second@example.test')
        self.service.db.execute("UPDATE subscribers SET expires=? WHERE status='pending'", (time.time() - 1,))
        with self.assertRaises(CommunicationError):
            self.service.token_action('confirm', token)

    def test_suggestions_cv_destinations_and_private_download(self):
        data = {'name': 'Teste', 'email': 'person@example.test', 'message': 'Sugestão', 'category': 'Sugestão', 'stores': ['1'], 'privacy': True}
        result = self.service.submit('message', data)
        self.assertTrue(result['testMode'])
        pdf = b'%PDF-1.4\nTest curriculum\n%%EOF'
        career = self.service.submit('career', {**data, 'stores': ['1', '9'], 'filename': '../../cv.pdf', 'fileBase64': base64.b64encode(pdf).decode()})
        rows = self.service.dashboard()['submissions']
        self.assertEqual(len(rows), 2)
        self.assertTrue(all('cv' not in row for row in rows))
        mail = self.service.db.execute('SELECT * FROM mail WHERE submission=?', (career['reference'],)).fetchone()
        self.assertEqual(mail['recipient'], 'caixa-local@example.test')
        parsed = BytesParser(policy=policy.default).parsebytes(mail['mime'])
        self.assertIsNone(parsed['Reply-To'])
        self.assertEqual(list(parsed.iter_attachments()), [])
        self.assertNotIn(data['email'], parsed.get_content())
        saved = self.service.db.execute('SELECT filename, cv FROM submissions WHERE id=?', (career['reference'],)).fetchone()
        self.assertEqual((saved['filename'], saved['cv']), ('curriculo.pdf', pdf))
        for changes in [{'stores': ['unknown']}, {'stores': []}, {'fileBase64': 'oops'}, {'filename': 'cv.exe'}, {'privacy': False}]:
            with self.assertRaises(CommunicationError):
                self.service.submit('career', {**data, 'filename': 'cv.pdf', 'fileBase64': base64.b64encode(pdf).decode(), **changes})
        self.assertEqual(len(self.service.dashboard()['submissions']), 2)
        self.service.delete_submission(career['reference'])
        self.assertIsNone(self.service.db.execute('SELECT cv FROM submissions WHERE id=?', (career['reference'],)).fetchone())
        self.assertIsNone(self.service.db.execute('SELECT id FROM mail WHERE submission=?', (career['reference'],)).fetchone())

    def test_transaction_rolls_back_when_destination_invalid(self):
        self.service.env['MH_MESSAGES_EMAIL'] = 'invalid'
        with self.assertRaises(CommunicationError):
            self.service.submit('message', {'name': 'Teste', 'email': 'person@example.test', 'message': 'Teste', 'category': 'Comentário', 'stores': [], 'privacy': True})
        self.assertEqual(self.service.dashboard()['submissions'], [])

    def test_smtp_requires_explicit_destinations_and_local_mode_never_sends(self):
        data = {'name': 'Teste', 'email': 'person@example.test', 'message': 'Teste', 'category': 'Comentário', 'stores': [], 'privacy': True}
        self.service.mode = 'smtp'
        self.service.env.update({
            'MH_SMTP_HOST': 'smtp.example.test', 'MH_MAIL_FROM': 'newsletter@example.test',
            'MH_OPERATOR_NAME': 'Operador de teste', 'MH_OPERATOR_ADDRESS': 'Morada de teste',
            'MH_PRIVACY_EMAIL': 'privacidade@example.test', 'MH_LEGAL_READY': '1',
        })
        with self.assertRaises(CommunicationError):
            self.service.submit('message', data)
        self.assertEqual(self.service.dashboard()['submissions'], [])
        campaign = self.service.campaign({'subject': 'Teste', 'body': 'Teste'})
        with self.assertRaises(CommunicationError):
            self.service.send_campaign({'id': campaign}, test=True)

        self.service.env['MH_MESSAGES_EMAIL'] = 'atendimento@example.test'
        self.service.submit('message', data)
        self.service.mode = 'local'
        with patch('backend.communications.smtplib.SMTP') as smtp:
            self.service.dispatch_one()
            smtp.assert_not_called()
        self.assertEqual(self.service.dashboard()['mail'][0]['state'], 'queued')

        legal_root = Path(self.tmp.name) / 'public'
        (legal_root / 'data').mkdir(parents=True)
        (legal_root / 'data/legal.json').write_text('{"status":"approved","productionApproved":true}')
        self.service.public_root = legal_root
        self.service.base_url = 'https://example.test'
        self.service.mode = 'smtp'
        self.service.production = True
        self.assertFalse(self.service.ready())
        self.service.env['MH_CAREERS_EMAIL'] = 'recrutamento@example.test'
        self.assertTrue(self.service.ready())

    def test_retention_rate_limits_and_no_raw_ip_storage(self):
        for _ in range(10):
            self.service.guard('127.0.0.9', {})
        with self.assertRaises(CommunicationError):
            self.service.guard('127.0.0.9', {})
        self.assertNotIn('127.0.0.9', self.service.attempts)
        self.subscribe()
        self.service.db.execute('UPDATE subscribers SET expires=?', (time.time() - 86401,))
        self.service.db.commit()
        self.service.last_purge = 0
        self.service.purge()
        self.assertEqual(self.service.dashboard()['subscribers'], [])
        self.assertEqual(self.service.dashboard()['mail'], [])

    def test_smtp_worker_rechecks_consent_and_does_not_auto_retry(self):
        self.service.token_action('confirm', self.subscribe())
        self.service.mode = 'smtp'
        self.service.env.update({'MH_SMTP_HOST': 'smtp.example.test', 'MH_MAIL_FROM': 'newsletter@example.test'})
        campaign = self.service.campaign({'subject': 'Assunto', 'body': 'Texto'})
        self.service.send_campaign({'id': campaign})
        class FakeSMTP:
            calls = []
            def __init__(self, *args, **kwargs): pass
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def starttls(self, **kwargs): pass
            def sendmail(self, *args): self.calls.append(args)
        with patch('backend.communications.smtplib.SMTP', FakeSMTP):
            self.service.dispatch_one()
            self.service.dispatch_one()
        self.assertEqual(len(FakeSMTP.calls), 1)
        self.assertEqual(self.service.db.execute('SELECT state,mime FROM mail WHERE campaign=?', (campaign,)).fetchone()[:], ('sent', None))
        campaign2 = self.service.campaign({'subject': 'Falha', 'body': 'Texto'})
        self.service.send_campaign({'id': campaign2})
        with patch('backend.communications.smtplib.SMTP', side_effect=OSError('offline')):
            self.service.dispatch_one()
            self.service.dispatch_one()
        self.assertEqual(self.service.db.execute('SELECT state FROM mail WHERE campaign=?', (campaign2,)).fetchone()[0], 'failed')
        campaign3 = self.service.campaign({'subject': 'Retirado', 'body': 'Texto'})
        self.service.send_campaign({'id': campaign3})
        self.service.db.execute("UPDATE subscribers SET status='unsubscribed'")
        self.service.db.commit()
        with patch('backend.communications.smtplib.SMTP') as smtp:
            self.service.dispatch_one()
            smtp.assert_not_called()

    def test_cancellation_remains_available_when_mail_or_legal_configuration_is_off(self):
        self.service.token_action('confirm', self.subscribe())
        token = self.token('Bem-vindo ao nosso horizonte', 'unsubscribe')
        self.service.production = True
        self.assertFalse(self.service.ready())
        self.service.guard('127.0.0.1', {}, requires_ready=False)
        self.service.token_action('unsubscribe', token)
        self.assertEqual(self.service.dashboard()['counts'], {'unsubscribed': 1})

    def test_production_is_unavailable_until_mail_and_legal_setup(self):
        self.service.production = True
        self.assertFalse(self.service.ready())
        with self.assertRaises(CommunicationError):
            self.service.guard('127.0.0.1', {})
        self.assertEqual(self.service.dashboard()['submissions'], [])


class CommunicationHTTPTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.server = create_server(port=0, data_directory=self.tmp.name)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.tmp.cleanup()

    def request(self, method, path, data=None, cookie=None, origin=None):
        headers = {'Content-Type': 'application/json'}
        if cookie: headers['Cookie'] = cookie
        if origin: headers['Origin'] = origin
        client = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        client.request(method, path, json.dumps(data or {}) if method == 'POST' else None, headers)
        response = client.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        client.close()
        return result

    def test_public_routes_real_404_private_apis_and_csrf(self):
        for path in ['/contactos/', '/trabalhe-connosco/', '/newsletter/', '/js/forms.js', '/api/communications/config']:
            self.assertEqual(self.request('GET', path)[0], 200, path)
        status, headers, body = self.request('GET', '/missing-page')
        self.assertEqual(status, 404)
        self.assertIn('fora do horizonte'.encode(), body)
        self.assertEqual(self.request('HEAD', '/missing-page')[2], b'')
        self.assertEqual(self.request('GET', '/api/communications')[0], 401)
        self.assertEqual(self.request('GET', '/js/panel-communications.js')[0], 401)
        self.assertEqual(self.request('GET', '/api/communications/mail/' + 'a' * 32)[0], 401)
        self.assertEqual(self.request('POST', '/api/communications/send', {'id': 'a' * 32})[0], 401)
        self.assertEqual(self.request('POST', '/api/messages', {}, origin='https://foreign.test')[0], 403)
        _, headers, _ = self.request('POST', '/api/auth/login', {'email': 'adminlogin', 'password': '123456'})
        cookie = headers['Set-Cookie'].split(';')[0]
        self.assertEqual(self.request('GET', '/api/communications', cookie=cookie)[0], 200)
        self.assertEqual(self.request('POST', '/api/communications/campaign', {'subject': 'Teste', 'body': 'Olá'}, cookie=cookie)[0], 200)
        for path in ['/.runtime/communications.sqlite3', '/backend/communications.py', '/public/data/lojas.json', '/archive/', '/.env']:
            self.assertEqual(self.request('GET', path)[0], 404, path)

    def test_messages_and_base_url_use_running_server(self):
        status, _, body = self.request('POST', '/api/messages', {'name': 'Teste', 'email': 'person@example.test', 'stores': ['9'], 'category': 'Reclamação', 'message': 'Apenas um teste', 'privacy': True})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.server.communications.base_url, f'http://127.0.0.1:{self.server.server_port}')
        status, _, body = self.request('POST', '/api/newsletter/subscribe', {'email': 'person@example.test', 'consent': True})
        self.assertEqual(status, 200, body)
        self.assertEqual(self.server.communications.dashboard()['counts'], {'pending': 1})
