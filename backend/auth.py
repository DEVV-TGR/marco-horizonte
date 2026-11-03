"""In-memory authentication for the local demo and an explicit production mode."""

import hashlib
import hmac
import ipaddress
import json
import secrets
import threading
import time
from dataclasses import dataclass, field, replace
from urllib.parse import urlsplit
from pathlib import Path


COOKIE_NAME = "mh_panel_session"
SESSION_TTL = 8 * 60 * 60
PASSWORD_ITERATIONS = 600_000
DEMO_USERNAME = "adminlogin"
DEMO_PASSWORD = "123456"


def password_record(password):
    salt = secrets.token_bytes(32)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS)
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${derived.hex()}"


def parse_password_record(value):
    try:
        algorithm, iterations, salt, derived = value.split("$")
        iterations, salt, derived = int(iterations), bytes.fromhex(salt), bytes.fromhex(derived)
        if algorithm != "pbkdf2_sha256" or not PASSWORD_ITERATIONS <= iterations <= 2_000_000 or len(salt) < 16 or len(salt) > 64 or len(derived) != 32:
            raise ValueError()
        return iterations, salt, derived
    except (AttributeError, ValueError):
        raise ValueError("O ficheiro de contas contém um hash de palavra-passe inválido.")


def safe_panel_redirect(value):
    """Keep the existing redirect contract, without accepting external URLs."""
    if not isinstance(value, str) or len(value) > 500:
        return "/painel/"
    try:
        parsed = urlsplit(value)
    except ValueError:
        return "/painel/"
    if parsed.scheme or parsed.netloc or "\\" in value or any(ord(c) < 32 for c in value):
        return "/painel/"
    return "/painel/"


@dataclass
class AuthConfig:
    # The legacy API field is named email; local access also accepts usernames.
    email: str = DEMO_USERNAME
    password: str = field(default=DEMO_PASSWORD, repr=False)
    secure_cookie: bool = False
    session_ttl: int = SESSION_TTL
    max_attempts: int = 5
    throttle_window: int = 60
    environment: str = "demo"
    log_requests: bool = False
    accounts_file: str = None

    def validate(self, host="127.0.0.1"):
        if self.environment not in {"demo", "production"}:
            raise ValueError("MH_ENV deve ser demo ou production.")
        if not self.accounts_file and (not isinstance(self.email, str) or not self.email.strip() or len(self.email) > 254 or any(char.isspace() or ord(char) < 32 for char in self.email.strip())):
            raise ValueError("Configure um MH_ADMIN_USERNAME válido.")
        if not self.accounts_file and (not isinstance(self.password, str) or not self.password or len(self.password) > 512):
            raise ValueError("Configure MH_ADMIN_PASSWORD.")
        if min(self.session_ttl, self.max_attempts, self.throttle_window) <= 0:
            raise ValueError("Os limites de sessão e tentativas devem ser positivos.")
        if self.environment == "production":
            if not self.accounts_file:
                raise ValueError("Produção exige MH_ACCOUNTS_FILE com contas individuais autorizadas, fora da raiz pública.")
            if not self.secure_cookie:
                raise ValueError("Produção exige HTTPS no proxy e MH_SECURE_COOKIE=1.")
        else:
            try:
                loopback = ipaddress.ip_address(host).is_loopback
            except ValueError:
                loopback = host == "localhost"
            if not loopback:
                raise ValueError("A demo só pode escutar no endereço local. Configure MH_ENV=production para outro endereço.")


def config_from_environment(environ):
    """Secrets are read by the server only, never written into public content."""
    environment = environ.get("MH_ENV", "demo")
    return AuthConfig(
        email=environ.get("MH_ADMIN_USERNAME", environ.get("MH_ADMIN_EMAIL", "" if environment == "production" else DEMO_USERNAME)),
        password=environ.get("MH_ADMIN_PASSWORD", "" if environment == "production" else DEMO_PASSWORD),
        secure_cookie=environ.get("MH_SECURE_COOKIE") == "1",
        environment=environment,
        log_requests=environ.get("MH_LOG_REQUESTS") == "1",
        accounts_file=environ.get("MH_ACCOUNTS_FILE") or None,
    )


class AuthState:
    def __init__(self, config):
        # Keep only the derived password in long-lived application state.
        self.config = replace(config, password="")
        self.email = config.email.strip().lower()
        self.salt = secrets.token_bytes(32)
        self.password_hash = self._hash(config.password)
        self.sessions = {}
        self.attempts = {}
        self.lock = threading.RLock()
        self.accounts = {}
        self.accounts_stamp = None
        if config.accounts_file:
            self._reload_accounts(force=True)

    def _reload_accounts(self, force=False):
        if not self.config.accounts_file:
            return
        try:
            path = Path(self.config.accounts_file).expanduser().resolve()
            stat = path.stat()
            stamp = (stat.st_mtime_ns, stat.st_size, stat.st_ino)
            with self.lock:
                if not force and stamp == self.accounts_stamp:
                    return
                if stat.st_size > 256 * 1024:
                    raise ValueError("O ficheiro de contas excede o limite permitido.")
                values = json.loads(path.read_text(encoding="utf-8"))
                if not isinstance(values, list) or not values or len(values) > 100:
                    raise ValueError("O ficheiro de contas deve conter uma lista de contas individuais.")
                accounts = {}
                for value in values:
                    if not isinstance(value, dict) or set(value) - {"email", "passwordHash", "active"}:
                        raise ValueError("O ficheiro de contas contém campos não previstos.")
                    email = value.get("email")
                    if not isinstance(email, str) or "@" not in email or len(email) > 254 or not isinstance(value.get("active"), bool):
                        raise ValueError("Verifique o e-mail e o estado das contas individuais.")
                    email = email.strip().lower()
                    if email in accounts or email in {DEMO_USERNAME, "developer@gmail.com"}:
                        raise ValueError("Use contas individuais sem a conta de exemplo nem duplicados.")
                    parse_password_record(value.get("passwordHash"))
                    accounts[email] = value
                self.accounts, self.accounts_stamp = accounts, stamp
                self.sessions = {token: session for token, session in self.sessions.items() if self._account_active(session)}
        except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
            # A missing/invalid account file fails closed and revokes sessions.
            with self.lock:
                self.accounts, self.accounts_stamp, self.sessions = {}, None, {}
            if force:
                raise ValueError("Não foi possível validar MH_ACCOUNTS_FILE. Verifique o ficheiro privado e os hashes.") from error

    def _account_active(self, session):
        account = self.accounts.get(session["email"])
        return bool(account and account["active"] and account["passwordHash"] == session.get("accountVersion"))

    def _hash(self, password):
        # PBKDF2 is available in Python's standard library. The work factor follows
        # OWASP's SHA-256 recommendation; this demo does not persist a password DB.
        return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), self.salt, PASSWORD_ITERATIONS)

    def credentials_match(self, email, password):
        try:
            if self.config.accounts_file:
                self._reload_accounts()
                account = self.accounts.get(email.strip().lower())
                if not account or not account["active"]:
                    self._hash(password)
                    return False
                iterations, salt, derived = parse_password_record(account["passwordHash"])
                return hmac.compare_digest(hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations), derived)
            email_matches = hmac.compare_digest(email.strip().lower().encode("utf-8"), self.email.encode("utf-8"))
            password_matches = hmac.compare_digest(self._hash(password), self.password_hash)
        except UnicodeEncodeError:
            return False
        return email_matches and password_matches

    def _clean(self, now):
        self.sessions = {key: value for key, value in self.sessions.items() if value["expires"] > now}
        self.attempts = {key: value for key, value in self.attempts.items() if value[1] > now}

    def prune(self):
        with self.lock:
            self._clean(time.time())

    def begin_attempt(self, address):
        with self.lock:
            now = time.time()
            self._clean(now)
            count, until = self.attempts.get(address, (0, now + self.config.throttle_window))
            if count >= self.config.max_attempts:
                return max(1, int(until - now) + 1)
            self.attempts[address] = (count + 1, until)
            return 0

    def create_session(self, address, previous=None, email=None):
        token = secrets.token_urlsafe(48)
        with self.lock:
            now = time.time()
            self._clean(now)
            self.sessions.pop(previous, None)
            self.attempts.pop(address, None)
            email = email.strip().lower() if self.config.accounts_file else self.email
            self.sessions[token] = {"email": email, "expires": now + self.config.session_ttl}
            if self.config.accounts_file:
                self.sessions[token]["accountVersion"] = self.accounts[email]["passwordHash"]
        return token

    def session(self, token):
        self._reload_accounts()
        with self.lock:
            self._clean(time.time())
            return self.sessions.get(token)

    def end_session(self, token):
        with self.lock:
            self.sessions.pop(token, None)
