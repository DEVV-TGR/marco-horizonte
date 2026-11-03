"""Access-control integration tests: python3 -m unittest discover -s tests -p 'test_*.py'."""

import http.client
import json
import tempfile
import contextlib
import io
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import AuthConfig, AuthState, COOKIE_NAME, create_server
from backend.auth import config_from_environment, password_record


class AuthServerTests(unittest.TestCase):
    def setUp(self):
        self.server = create_server(port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.host = f"127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def request(self, method, path, data=None, cookie=None, headers=None, raw_body=None):
        request_headers = {}
        body = None
        if method in {"POST", "PUT", "DELETE"}:
            body = raw_body if raw_body is not None else json.dumps(data if data is not None else {})
            request_headers.update({"Content-Type": "application/json", "Origin": f"http://{self.host}"})
        if cookie:
            request_headers["Cookie"] = cookie
        request_headers.update(headers or {})
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        connection.request(method, path, body, request_headers)
        response = connection.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return result

    def login(self, **kwargs):
        status, headers, body = self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456", **kwargs})
        self.assertEqual(status, 200, body)
        return headers["Set-Cookie"].split(";", 1)[0], headers, json.loads(body)

    def test_panel_and_script_require_a_server_session(self):
        for route in ["/painel", "/painel/", "/painel/index.html", "/%70ainel/", "/painel/?demo=1"]:
            status, headers, body = self.request("GET", route)
            self.assertEqual(status, 303, route)
            self.assertEqual(headers["Location"], "/login/?next=%2Fpainel%2F")
            self.assertEqual(body, b"")
        for route in ["/js/panel.js", "/js/%70anel.js?v=1"]:
            self.assertEqual(self.request("GET", route)[0], 401)
        self.assertEqual(self.request("HEAD", "/painel/")[0], 303)
        self.assertEqual(self.request("GET", "/painel/", cookie=f"{COOKIE_NAME}=forged")[0], 303)

    def test_correct_login_opens_panel_and_logout_revokes_session(self):
        cookie, headers, payload = self.login()
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        self.assertIn("SameSite=Lax", headers["Set-Cookie"])
        self.assertIn("Path=/", headers["Set-Cookie"])
        self.assertEqual(payload["redirect"], "/painel/")
        status, headers, body = self.request("GET", "/api/auth/session", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["email"], "adminlogin")
        self.assertGreater(json.loads(body)["expiresAt"], time.time() * 1000)
        status, headers, body = self.request("GET", "/painel/", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers["Cache-Control"])
        self.assertIn(b"id=\"panel\"", body)
        self.assertEqual(self.request("GET", "/js/panel.js", cookie=cookie)[0], 200)
        self.assertEqual(self.request("HEAD", "/js/panel.js", cookie=cookie)[2], b"")
        status, headers, body = self.request("POST", "/api/auth/logout", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertIn("Max-Age=0", headers["Set-Cookie"])
        self.assertEqual(self.request("GET", "/painel/", cookie=cookie)[0], 303)
        self.assertEqual(self.request("GET", "/api/auth/session", cookie=cookie)[0], 401)

    def test_invalid_credentials_are_generic_and_do_not_create_sessions(self):
        for data in [{"email": "wrong@example.com", "password": "123456"}, {"email": "adminlogin", "password": "wrong"}, {"email": [], "password": {}}, {"email": "x" * 255, "password": "123456"}]:
            status, headers, body = self.request("POST", "/api/auth/login", data)
            self.assertEqual(status, 401)
            self.assertNotIn("Set-Cookie", headers)
            self.assertEqual(json.loads(body)["error"], "O utilizador ou a palavra-passe não estão corretos.")
        self.assertEqual(self.server.auth.sessions, {})

    def test_malformed_unicode_credentials_are_rejected_without_crashing(self):
        for data in [{"email": "\ud800", "password": "123456"}, {"email": "adminlogin", "password": "\udfff"}]:
            status, headers, body = self.request("POST", "/api/auth/login", data)
            self.assertEqual(status, 401)
            self.assertNotIn("Set-Cookie", headers)
            self.assertIn("error", json.loads(body))
        self.assertEqual(self.request("GET", "/api/auth/session")[0], 401)

    def test_malformed_and_oversized_json_fail_without_creating_a_session(self):
        for body in ('[]', '{"email":', '{"email": NaN}', 'null'):
            self.assertEqual(self.request("POST", "/api/auth/login", raw_body=body)[0], 400)
        self.assertEqual(self.request("POST", "/api/auth/login", {"email": "x" * 5000})[0], 413)
        self.assertEqual(self.server.auth.sessions, {})

    def test_failed_login_is_throttled(self):
        for _ in range(5):
            self.assertEqual(self.request("POST", "/api/auth/login", {"email": "wrong@example.com", "password": "wrong"})[0], 401)
        status, headers, body = self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456"})
        self.assertEqual(status, 429)
        self.assertGreater(int(headers["Retry-After"]), 0)
        self.assertEqual(self.server.auth.sessions, {})

    def test_external_redirects_cannot_be_used(self):
        for destination in ["https://example.com/", "//example.com/", "/\\example.com", "/painel/../login/", "/painel/?next=https://example.com", "//["]:
            _, _, payload = self.login(next=destination)
            self.assertEqual(payload["redirect"], "/painel/")

    def test_cross_origin_mutations_are_rejected(self):
        cookie, _, _ = self.login()
        self.assertEqual(self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456"}, headers={"Origin": "https://example.com"})[0], 403)
        self.assertEqual(self.request("POST", "/api/auth/logout", cookie=cookie, headers={"Origin": "https://example.com"})[0], 403)
        self.assertEqual(self.request("POST", "/api/auth/logout", cookie=cookie, headers={"Origin": "https://["})[0], 403)
        self.assertEqual(self.request("POST", "/api/auth/logout", cookie=cookie, headers={"Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(self.request("POST", "/api/auth/login", headers={"Content-Type": "application/x-www-form-urlencoded"})[0], 403)
        self.assertEqual(self.request("GET", "/api/auth/session", cookie=cookie)[0], 200)

    def test_session_expiry_and_rotation(self):
        cookie, _, _ = self.login()
        status, headers, body = self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456"}, cookie=cookie)
        self.assertEqual(status, 200)
        newer_cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.assertNotEqual(cookie, newer_cookie)
        self.assertEqual(self.request("GET", "/api/auth/session", cookie=cookie)[0], 401)
        token = newer_cookie.split("=", 1)[1]
        with self.server.auth.lock:
            self.server.auth.sessions[token]["expires"] = time.time() - 1
        self.assertEqual(self.request("GET", "/api/auth/session", cookie=newer_cookie)[0], 401)
        self.assertEqual(self.request("GET", "/painel/", cookie=newer_cookie)[0], 303)

    def test_public_pages_remain_open_and_private_source_is_not_served(self):
        for route in ["/", "/login/", "/assets/logo-marco-horizonte-transparente-v5.png", "/data/lojas.json"]:
            self.assertEqual(self.request("GET", route)[0], 200, route)
        for route in ["/server.py", "/.git/config", "/tests/test_auth_server.py", "/data/", "/assets/", "/assets/../server.py", "/assets/%2e%2e/server.py", "/docs/DEMO.md", "/backend/auth.py", "/.runtime/content.sqlite3", "/data/private.json", "/data/backup.json", "/assets/%00.jpg", "/js/unknown.js"]:
            self.assertEqual(self.request("GET", route)[0], 404, route)

    def test_content_apis_require_authentication_and_local_demo_cannot_publish(self):
        for method, path in [("GET", "/api/content"), ("GET", "/api/flyer"), ("PUT", "/api/content"), ("PUT", "/api/flyer"), ("DELETE", "/api/flyer"), ("POST", "/api/content/import")]:
            self.assertEqual(self.request(method, path)[0], 401)
        cookie, _, _ = self.login()
        self.assertEqual(json.loads(self.request("GET", "/api/content", cookie=cookie)[2])["mode"], "local")
        self.assertEqual(self.request("PUT", "/api/content", {"stores": []}, cookie=cookie)[0], 409)
        self.assertEqual(self.request("PUT", "/api/content", {"stores": []}, cookie=cookie, headers={"Origin": "https://example.com"})[0], 403)

    def test_request_logging_omits_addresses_identifiers_and_queries(self):
        self.server.auth.config.log_requests = True
        output = io.StringIO()
        with contextlib.redirect_stderr(output):
            self.request("GET", "/?morada=private-address-and-name")
            self.request("GET", "/private-person?email=person@example.com")
        value = output.getvalue()
        self.assertIn("GET static 200", value)
        self.assertIn("GET unavailable 404", value)
        for private in ("127.0.0.1", "private-address", "private-person", "person@example.com"):
            self.assertNotIn(private, value)

    def test_configured_credentials_and_secure_cookie(self):
        self.server.auth = AuthState(AuthConfig(email="admin@example.test", password="different-password", secure_cookie=True))
        status, _, _ = self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456"}, headers={"Origin": f"https://{self.host}"})
        self.assertEqual(status, 401)
        status, headers, body = self.request("POST", "/api/auth/login", {"email": "admin@example.test", "password": "different-password"}, headers={"Origin": f"https://{self.host}"})
        self.assertEqual(status, 200)
        self.assertIn("; Secure", headers["Set-Cookie"])


class ConfigurationAndAccountTests(unittest.TestCase):
    def test_local_username_and_environment_override(self):
        config = config_from_environment({})
        config.validate()
        state = AuthState(config)
        self.assertTrue(state.credentials_match("adminlogin", "123456"))
        self.assertTrue(state.credentials_match(" ADMINLOGIN ", "123456"))
        self.assertFalse(state.credentials_match("developer@gmail.com", "123456"))
        self.assertFalse(state.credentials_match("adminlogin", "wrong"))
        custom = config_from_environment({"MH_ADMIN_USERNAME": "manager", "MH_ADMIN_PASSWORD": "local-test-password"})
        custom.validate()
        self.assertTrue(AuthState(custom).credentials_match("manager", "local-test-password"))
        self.assertEqual(config_from_environment({"MH_ADMIN_EMAIL": "staff@example.test"}).email, "staff@example.test")
        for username in ("", "  ", "two users", "user\nname"):
            with self.subTest(username=username), self.assertRaises(ValueError):
                AuthConfig(email=username).validate()

    def test_production_fails_closed_without_individual_accounts_and_https(self):
        with self.assertRaises(ValueError):
            config_from_environment({"MH_ENV": "production"}).validate()
        with self.assertRaises(ValueError):
            AuthConfig(environment="production", accounts_file="/private/accounts.json").validate()
        with self.assertRaises(ValueError):
            AuthConfig().validate("0.0.0.0")
        AuthConfig(environment="production", accounts_file="/private/accounts.json", secure_cookie=True).validate("0.0.0.0")

    def test_account_deactivation_and_password_change_revoke_existing_sessions(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "accounts.json"
            account = {"email": "staff@example.test", "passwordHash": password_record("a-long-test-password"), "active": True}
            path.write_text(json.dumps([account]))
            state = AuthState(AuthConfig(accounts_file=str(path)))
            self.assertTrue(state.credentials_match(account["email"], "a-long-test-password"))
            self.assertFalse(state.credentials_match(account["email"], "wrong"))
            token = state.create_session("127.0.0.1", email=account["email"])
            self.assertEqual(state.session(token)["email"], account["email"])
            account["active"] = False
            path.write_text(json.dumps([account]))
            self.assertIsNone(state.session(token))
            self.assertFalse(state.credentials_match(account["email"], "a-long-test-password"))
            account["active"] = True
            path.write_text(json.dumps([account]))
            self.assertTrue(state.credentials_match(account["email"], "a-long-test-password"))
            token = state.create_session("127.0.0.1", email=account["email"])
            account["passwordHash"] = password_record("another-long-test-password")
            path.write_text(json.dumps([account]))
            self.assertIsNone(state.session(token))
            self.assertTrue(state.credentials_match(account["email"], "another-long-test-password"))
            token = state.create_session("127.0.0.1", email=account["email"])
            path.write_text("not-json")
            self.assertIsNone(state.session(token))
            self.assertFalse(state.credentials_match(account["email"], "another-long-test-password"))

    def test_password_material_is_derived_and_salted_per_state(self):
        first, second = AuthState(AuthConfig()), AuthState(AuthConfig())
        self.assertNotEqual(first.salt, second.salt)
        self.assertNotEqual(first.password_hash, second.password_hash)
        self.assertEqual(first.config.password, "")
        self.assertNotIn("123456", repr(AuthConfig()))


if __name__ == "__main__":
    unittest.main()
