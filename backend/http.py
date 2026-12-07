#!/usr/bin/env python3
"""Local site server: private authentication and optional SQLite publication.

Default: python3 server.py --port 8011 (loopback-only browser-storage demo).
Shared staff content: MH_CONTENT_MODE=server, optionally MH_DATA_DIR outside webroot.
See docs/BACKEND-SEGURANCA.md before configuring an HTTPS production proxy.
"""

import argparse
import getpass
import json
import os
import sqlite3
import time
from email.utils import formatdate
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlsplit

from backend.communications import Communications, CommunicationError
from backend.auth import AuthConfig, AuthState, COOKIE_NAME, SESSION_TTL, config_from_environment, safe_panel_redirect, password_record
from backend.content import CONTENT_BODY_LIMIT, STORE_BODY_LIMIT, ContentError, ContentRepository, read_json
from backend.files import BASE_DATA, PANEL_RESOURCES, allowed_resource, data_file, locate_resource, request_path, resource_name

BODY_LIMIT = 4096


def reject_nonfinite_number(value):
    raise ValueError("JSON must not contain non-finite numbers.")


class SiteHTTPServer(ThreadingHTTPServer):
    def service_actions(self):
        self.auth.prune()

    def server_close(self):
        super().server_close()
        communications = getattr(self, "communications", None)
        if communications:
            communications.close()
            self.communications = None
        repository = getattr(self, "content", None)
        if repository:
            repository.close()
            self.content = None


class SiteHandler(SimpleHTTPRequestHandler):
    server_version = "MarcoHorizonte"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(args[2].site_root), **kwargs)

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # No raw URL, IP, search text, cookie, account or submitted content is logged.
        pass

    def log_request(self, code="-", size="-"):
        if self.server.auth.config.log_requests:
            path = self._request_path()
            if path in {"/api/auth/login", "/api/auth/logout", "/api/auth/session", "/api/content", "/api/flyer", "/api/content/import"}:
                route = path
            elif path and allowed_resource(resource_name(path), include_auth=True):
                route = "static"
            else:
                route = "unavailable"
            import sys
            sys.stderr.write(f"{formatdate(usegmt=True)} {self.command} {route} {code}\n")

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        if self._protected_path() or (self._request_path() or "").startswith("/login"):
            self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def _request_path(self):
        return request_path(self.path)

    def _protected_path(self):
        path = self._request_path()
        return bool(path and resource_name(path) in PANEL_RESOURCES)

    def _session_token(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            return cookie[COOKIE_NAME].value if COOKIE_NAME in cookie else None
        except CookieError:
            return None

    def _session(self):
        return self.server.auth.session(self._session_token())

    def _cookie(self, token="", expire=False):
        age = 0 if expire else self.server.auth.config.session_ttl
        expires = formatdate(0 if expire else time.time() + age, usegmt=True)
        value = f"{COOKIE_NAME}={token}; Path=/; Max-Age={age}; Expires={expires}; HttpOnly; SameSite=Lax"
        if self.server.auth.config.secure_cookie:
            value += "; Secure"
        return value

    def _json(self, status, payload, cookie=None, retry_after=None):
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self._bytes(status, body, "application/json; charset=utf-8", cookie, retry_after)

    def _bytes(self, status, body, content_type, cookie=None, retry_after=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store, max-age=0")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        if retry_after:
            self.send_header("Retry-After", str(retry_after))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _redirect(self, location, expire=False):
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store, max-age=0")
        if expire:
            self.send_header("Set-Cookie", self._cookie(expire=True))
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _same_origin(self):
        if self.headers.get("Sec-Fetch-Site") == "cross-site":
            return False
        origin = self.headers.get("Origin")
        if not origin:
            # JSON is not a browser simple request; cross-origin JSON preflight
            # is rejected (no CORS/OPTIONS endpoint). CLI clients may omit Origin.
            return True
        try:
            parsed = urlsplit(origin)
        except ValueError:
            return False
        scheme = "https" if self.server.auth.config.secure_cookie else "http"
        return parsed.scheme == scheme and parsed.netloc.lower() == self.headers.get("Host", "").lower() and not parsed.username and not parsed.password and parsed.path in {"", "/"} and not parsed.query and not parsed.fragment

    def _public_file(self):
        path = self._request_path()
        if not path:
            return False
        relative = resource_name(path)
        return allowed_resource(relative, include_auth=True) and locate_resource(self.server.site_root, relative) is not None

    def send_error(self, code, message=None, explain=None):
        if code == 404:
            page = self.server.site_root / "404.html"
            if page.is_file():
                self._bytes(404, page.read_bytes(), "text/html; charset=utf-8")
                return
        super().send_error(code, message, explain)

    def translate_path(self, path):
        request = request_path(path)
        relative = resource_name(request) if request else None
        if relative in PANEL_RESOURCES or relative in BASE_DATA:
            located = locate_resource(self.server.site_root, relative)
            if located:
                return str(located)
        return super().translate_path(path)

    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None

    def _public_content(self, path):
        relative = resource_name(path)
        if relative == "data/legal.json":
            legal = read_json(data_file(self.server.site_root, relative))
            env = self.server.communications.env
            operator = {**legal.get("operator", {})}
            for field, variable in {"legalName": "MH_OPERATOR_NAME", "registeredAddress": "MH_OPERATOR_ADDRESS", "privacyEmail": "MH_PRIVACY_EMAIL"}.items():
                if env.get(variable):
                    operator[field] = env[variable]
            self._json(200, {**legal, "operator": operator})
            return True
        if relative == "data/config.json":
            if locate_resource(self.server.site_root, relative) is None:
                self.send_error(404, "Not found")
                return True
            config = read_json(data_file(self.server.site_root, relative))
            self._json(200, {**config, "contentMode": self.server.content_mode})
            return True
        repository = self.server.content
        if not repository:
            return False
        if relative == "data/lojas.json":
            self._json(200, repository.public_stores())
        elif relative == "data/folheto.json":
            self._json(200, repository.public_flyer())
        elif relative == "data/folheto-publicado.pdf":
            pdf = repository.pdf()
            if pdf:
                self._bytes(200, pdf, "application/pdf")
            else:
                self.send_error(404, "Not found")
        else:
            return False
        return True

    def do_GET(self):
        path = self._request_path()
        if not path:
            self.send_error(404, "Not found")
            return
        if path == "/api/communications/config":
            self._json(200, self.server.communications.public_config())
            return
        if path == "/api/communications" or path.startswith(("/api/communications/cv/", "/api/communications/mail/")):
            self._communications_get(path)
            return
        if path == "/api/auth/session":
            session = self._session()
            if not session:
                self._json(401, {"authenticated": False}, cookie=self._cookie(expire=True))
            else:
                self._json(200, {"authenticated": True, "email": session["email"], "expiresAt": int(session["expires"] * 1000), "contentMode": self.server.content_mode})
            return
        if path in {"/api/content", "/api/flyer"}:
            if not self._session():
                self._json(401, {"error": "É necessário iniciar sessão."}, cookie=self._cookie(expire=True))
            elif path == "/api/content":
                self._json(200, self.server.content.content() if self.server.content else {"mode": "local", "version": 1, "stores": [], "updatedAt": None})
            else:
                self._json(200, {"flyer": self.server.content.flyer() if self.server.content else None})
            return
        if path.startswith("/api/"):
            self._json(404, {"error": "Pedido indisponível."})
            return
        if self._public_content(path):
            return
        if not self._public_file():
            self.send_error(404, "Not found")
            return
        if self._protected_path() and not self._session():
            if resource_name(path).startswith(("js/", "css/")):
                self._json(401, {"error": "É necessário iniciar sessão."}, cookie=self._cookie(expire=True))
            else:
                self._redirect("/login/?next=" + quote("/painel/", safe=""), expire=True)
            return
        super().do_GET()

    def do_HEAD(self):
        self.do_GET()

    def copyfile(self, source, outputfile):
        if self.command != "HEAD":
            super().copyfile(source, outputfile)

    def _payload(self, limit):
        if not self._same_origin() or self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            self._json(403, {"error": "Pedido não permitido."})
            return None
        try:
            lengths = self.headers.get_all("Content-Length", [])
            if self.headers.get("Transfer-Encoding") or len(lengths) != 1:
                raise ValueError()
            size = int(lengths[0])
            if size < 1:
                raise ValueError()
            if size > limit:
                self.close_connection = True
                self._json(413, {"error": "O pedido excede o limite permitido."})
                return None
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError()
            payload = json.loads(raw.decode("utf-8"), parse_constant=reject_nonfinite_number)
            if not isinstance(payload, dict):
                raise ValueError()
        except (ValueError, UnicodeDecodeError, OSError):
            self.close_connection = True
            self._json(400, {"error": "Pedido inválido."})
            return None
        return payload

    def _auth_post(self, path):
        payload = self._payload(BODY_LIMIT)
        if payload is None:
            return
        if path == "/api/auth/logout":
            self.server.auth.end_session(self._session_token())
            self._json(200, {"authenticated": False}, cookie=self._cookie(expire=True))
            return
        address = self.client_address[0]
        retry_after = self.server.auth.begin_attempt(address)
        if retry_after:
            self._json(429, {"error": "Demasiadas tentativas. Aguarde um minuto e tente novamente."}, retry_after=retry_after)
            return
        email, password = payload.get("email"), payload.get("password")
        valid_fields = isinstance(email, str) and isinstance(password, str) and len(email) <= 254 and len(password) <= 512
        if not valid_fields or not self.server.auth.credentials_match(email, password):
            self._json(401, {"error": "O utilizador ou a palavra-passe não estão corretos."})
            return
        token = self.server.auth.create_session(address, self._session_token(), email=email)
        self._json(200, {"authenticated": True, "redirect": safe_panel_redirect(payload.get("next"))}, cookie=self._cookie(token))

    def _content_mutation(self, path):
        if not self._session():
            self._json(401, {"error": "É necessário iniciar sessão."}, cookie=self._cookie(expire=True))
            return
        limit = CONTENT_BODY_LIMIT if path in {"/api/flyer", "/api/content/import"} else STORE_BODY_LIMIT
        payload = self._payload(limit)
        if payload is None:
            return
        if not self.server.content:
            self._json(409, {"error": "Este servidor usa a demonstração local. A publicação partilhada não está ativada."})
            return
        try:
            if path == "/api/content/import" and self.command == "POST":
                result = self.server.content.import_browser_content(payload)
            elif path == "/api/content" and self.command == "PUT":
                result = self.server.content.save_stores(payload)
            elif path == "/api/content" and self.command == "DELETE":
                result = self.server.content.reset_stores(payload)
            elif path == "/api/flyer" and self.command == "PUT":
                result = self.server.content.save_flyer(payload)
            elif path == "/api/flyer" and self.command == "DELETE":
                result = self.server.content.reset_flyer()
            else:
                self._json(405, {"error": "Método indisponível."})
                return
            self._json(200, result)
        except ContentError as error:
            self._json(400, {"error": str(error)})
        except (sqlite3.DatabaseError, OSError):
            self._json(503, {"error": "Não foi possível guardar o conteúdo. Os dados anteriores foram conservados."})

    def _communications_get(self, path):
        if not self._session():
            self._json(401, {"error": "É necessário iniciar sessão."})
            return
        service = self.server.communications
        if path == "/api/communications":
            self._json(200, service.dashboard())
            return
        identifier = path.rsplit("/", 1)[-1]
        import re
        if not re.fullmatch(r"[a-f0-9]{32}", identifier):
            self._json(404, {"error": "Ficheiro indisponível."})
            return
        with service.lock:
            if "/cv/" in path:
                row = service.db.execute("SELECT cv FROM submissions WHERE id=? AND kind='career'", (identifier,)).fetchone()
                body, mime = (row[0], "application/pdf") if row else (None, None)
                filename = "curriculo.pdf"
            else:
                row = service.db.execute("SELECT mime FROM mail WHERE id=? AND state='local'", (identifier,)).fetchone()
                body, mime = (row[0], "message/rfc822") if row else (None, None)
                filename = "mensagem.eml"
        if not body:
            self._json(404, {"error": "Ficheiro indisponível."})
            return
        if "/mail/" in path and urlsplit(self.path).query == "preview=1":
            from email import policy
            from email.parser import BytesParser
            message = BytesParser(policy=policy.default).parsebytes(body)
            part = message.get_body(preferencelist=("plain",))
            self._json(200, {"subject": str(message["Subject"]), "body": part.get_content() if part else "Sem conteúdo de texto."})
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _communications_post(self, path):
        private = path.startswith("/api/communications/")
        if private and not self._session():
            self._json(401, {"error": "É necessário iniciar sessão."})
            return
        payload = self._payload(7 * 1024 * 1024 if path == "/api/careers" else 64 * 1024)
        if payload is None:
            return
        service = self.server.communications
        try:
            if path in {"/api/communications/delete", "/api/communications/status", "/api/communications/retry"}:
                import re
                identifier = payload.get("id")
                if not isinstance(identifier, str) or not re.fullmatch(r"[a-f0-9]{32}", identifier):
                    raise CommunicationError("Pedido inválido.")
            if not private:
                service.guard(self.client_address[0], payload, requires_ready=not (path == "/api/newsletter/action" and payload.get("action") == "unsubscribe"))
            if path in {"/api/messages", "/api/careers"}:
                result = service.submit("career" if path == "/api/careers" else "message", payload)
            elif path == "/api/newsletter/subscribe":
                service.subscribe(payload)
                result = {"message": "Se necessário, será enviada uma ligação de confirmação. Verifique o seu e-mail." if service.mode == "smtp" else "Inscrição de teste registada. A confirmação está na caixa de saída local do painel; não foi enviado e-mail.", "testMode": service.mode == "local"}
            elif path == "/api/newsletter/action":
                result = {"message": service.token_action(payload.get("action"), payload.get("token"))}
            elif path == "/api/communications/campaign":
                result = {"id": service.campaign(payload)}
            elif path in {"/api/communications/send", "/api/communications/test"}:
                result = {"recipients": service.send_campaign(payload, test=path.endswith("/test"))}
            elif path == "/api/communications/delete":
                service.delete_submission(payload.get("id"))
                result = {"message": "Pedido e ficheiros eliminados do servidor. Elimine também as cópias recebidas por e-mail, se existirem."}
            elif path == "/api/communications/status":
                if payload.get("status") not in {"new", "handled"}:
                    raise CommunicationError("Estado inválido.")
                with service.lock, service.db:
                    service.db.execute("UPDATE submissions SET status=? WHERE id=?", (payload["status"], payload.get("id")))
                result = {"message": "Estado atualizado."}
            elif path == "/api/communications/retry":
                with service.lock, service.db:
                    service.db.execute("UPDATE mail SET state='queued',error=NULL WHERE id=? AND state='failed'", (payload.get("id"),))
                result = {"message": "Envio colocado novamente em fila."}
            else:
                self._json(404, {"error": "Pedido indisponível."})
                return
            self._json(200, result)
        except CommunicationError as error:
            self._json(400, {"error": str(error)})
        except (sqlite3.DatabaseError, OSError, ValueError):
            self._json(503, {"error": "Não foi possível registar o pedido. Tente novamente."})

    def do_POST(self):
        path = self._request_path()
        if path in {"/api/messages", "/api/careers", "/api/newsletter/subscribe", "/api/newsletter/action"} or (path or "").startswith("/api/communications/"):
            self._communications_post(path)
        elif path in {"/api/auth/login", "/api/auth/logout"}:
            self._auth_post(path)
        elif path == "/api/content/import":
            self._content_mutation(path)
        else:
            self._json(404, {"error": "Pedido indisponível."})

    def do_PUT(self):
        path = self._request_path()
        if path in {"/api/content", "/api/flyer"}:
            self._content_mutation(path)
        else:
            self._json(404, {"error": "Pedido indisponível."})

    do_DELETE = do_PUT


def create_server(host="127.0.0.1", port=8000, config=None, directory=None, content_mode="local", data_directory=None):
    root = Path(directory or Path(__file__).resolve().parents[1] / "public").resolve()
    config = config or AuthConfig()
    config.validate(host)
    if config.accounts_file and Path(config.accounts_file).expanduser().resolve().is_relative_to(root):
        raise ValueError("MH_ACCOUNTS_FILE deve ficar fora da raiz pública.")
    if content_mode not in {"local", "server"}:
        raise ValueError("MH_CONTENT_MODE deve ser local ou server.")
    auth = AuthState(config)
    repository = ContentRepository(root, data_directory or root.parent / ".runtime") if content_mode == "server" else None
    try:
        server = SiteHTTPServer((host, port), SiteHandler)
    except Exception:
        if repository:
            repository.close()
        raise
    server.site_root, server.auth = root, auth
    server.content_mode, server.content = content_mode, repository
    try:
        communication_env = dict(os.environ)
        if config.environment != "production":
            communication_env.setdefault("MH_SITE_URL", f"{'https' if config.secure_cookie else 'http'}://{host}:{server.server_port}")
        server.communications = Communications(root, data_directory or root.parent / ".runtime", communication_env)
        server.communications.start()
    except Exception:
        server.server_close()
        raise
    server.daemon_threads = True
    return server


def main():
    parser = argparse.ArgumentParser(description="Marco Horizonte · servidor com login do painel")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--hash-password", action="store_true", help="Gerar hash de uma palavra-passe individual, sem a colocar nos argumentos.")
    parser.add_argument("--backup-content", metavar="FILE", help="Copiar e verificar SQLite para fora da raiz pública, sem iniciar HTTP.")
    parser.add_argument("--restore-content", metavar="FILE", help="Restaurar cópia SQLite verificada, sem iniciar HTTP; exige servidor parado.")
    args = parser.parse_args()
    if args.hash_password:
        password = getpass.getpass("Nova palavra-passe (mínimo 12 caracteres): ")
        if len(password) < 12 or len(password) > 512:
            parser.error("A palavra-passe deve ter entre 12 e 512 caracteres.")
        if password != getpass.getpass("Repetir palavra-passe: "):
            parser.error("As palavras-passe não coincidem.")
        print(password_record(password))
        return
    root = Path(__file__).resolve().parents[1] / "public"
    mode = os.environ.get("MH_CONTENT_MODE", "local")
    data_directory = os.environ.get("MH_DATA_DIR", str(root.parent / ".runtime"))
    if args.backup_content or args.restore_content:
        if mode != "server":
            parser.error("Defina MH_CONTENT_MODE=server para gerir cópias de conteúdo.")
        repository = ContentRepository(root, data_directory)
        try:
            if args.backup_content:
                print(f"Cópia verificada: {repository.backup(args.backup_content)}")
            else:
                # Preserve the currently stored work before restoring another copy.
                recovery_directory = Path(data_directory).resolve().parent
                if recovery_directory.is_relative_to(root):
                    recovery_directory = Path(args.restore_content).expanduser().resolve().parent
                recovery = recovery_directory / f"mh-before-restore-{time.time_ns()}.sqlite3"
                repository.backup(recovery)
                repository.restore(args.restore_content)
                print(f"Conteúdo restaurado. Recuperação anterior: {recovery}")
        except (ContentError, sqlite3.DatabaseError, OSError) as error:
            parser.error(str(error))
        finally:
            repository.close()
        return
    if not 1 <= args.port <= 65535:
        parser.error("--port deve estar entre 1 e 65535.")
    try:
        server = create_server(args.host, args.port, config_from_environment(os.environ), content_mode=mode, data_directory=data_directory)
    except (ValueError, OSError, sqlite3.DatabaseError) as error:
        parser.error(str(error))
    import signal
    def stop_server(signum, frame):
        # npm and the terminal can both forward the same interrupt. Finish cleanup once.
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        raise KeyboardInterrupt()
    signal.signal(signal.SIGINT, stop_server)
    signal.signal(signal.SIGTERM, stop_server)
    print(f"Marco Horizonte: http://{args.host}:{args.port} · painel protegido em /painel/ · conteúdo {mode}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
