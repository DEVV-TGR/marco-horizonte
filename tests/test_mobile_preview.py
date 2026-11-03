"""Read-only mobile preview route and isolation checks."""

import http.client
import importlib.util
import tempfile
import threading
import unittest
from pathlib import Path


SOURCE_ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("mobile_preview", SOURCE_ROOT / "preview_mobile.py")
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)


class QuietPreviewHandler(preview.MobilePreviewHandler):
    def log_message(self, format, *args):
        pass


class MobilePreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temporary.name).resolve()
        for name in ("assets", "css", "js", "data", "painel", "login", "privacidade", "cookies", "informacao-legal"):
            (cls.root / name).mkdir()
        (cls.root / "index.html").write_text("<html><head></head><body>Public site</body></html>")
        (cls.root / "mobile-preview.html").write_text('<iframe src="/site/"></iframe>')
        (cls.root / "js/app.js").write_text("export const publicSite=true;")
        (cls.root / "js/panel.js").write_text("private panel")
        (cls.root / "js/auth.js").write_text("private auth")
        (cls.root / "css/home.css").write_text("body{color:navy}")
        (cls.root / "data/config.json").write_text('{"name":"Public brand"}')
        (cls.root / "data/private.json").write_text('{"password":"PRIVATE"}')
        (cls.root / "data/backup.json").write_text('{"secret":"PRIVATE"}')
        (cls.root / "privacidade/index.html").write_text('<html><head><link href="/css/legal.css" rel="stylesheet"></head><body><a href="/cookies/">Cookies</a><script src="/js/legal.js"></script></body></html>')
        (cls.root / "cookies/index.html").write_text('<html><head></head><body>Cookies</body></html>')
        (cls.root / "informacao-legal/index.html").write_text('<html><head></head><body>Legal</body></html>')
        (cls.root / "server.py").write_text("PRIVATE SERVER SOURCE")
        (cls.root / "painel/index.html").write_text("private panel page")
        (cls.root / "login/index.html").write_text("private login page")
        (cls.root / "assets/private.js").symlink_to(cls.root / "server.py")
        (cls.root / "assets/leak.png").symlink_to(cls.root / "data/private.json")
        cls.outside = tempfile.NamedTemporaryFile(suffix=".js")
        cls.outside.write(b"PRIVATE EXTERNAL SOURCE")
        cls.outside.flush()
        (cls.root / "assets/outside.js").symlink_to(cls.outside.name)
        cls.server = preview.ThreadingHTTPServer(("127.0.0.1", 0), QuietPreviewHandler)
        cls.server.preview_root = cls.root
        cls.server.daemon_threads = True
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)
        cls.outside.close()
        cls.temporary.cleanup()

    def request(self, path, method="GET"):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        connection.request(method, path)
        response = connection.getresponse()
        status, headers, body = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return status, headers, body

    def test_parent_and_site_index(self):
        status, headers, body = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn(b'<iframe src="/site/">', body)
        for path in ("/site/", "/site/index.html", "/site/?loja=alpendurada"):
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertEqual(body.count(b'<base href="/site/">'), 1)
                self.assertEqual(int(headers["Content-Length"]), len(body))

    def test_public_resources_get_and_head(self):
        for path in ("/site/js/app.js?v=12", "/site/css/home.css", "/site/data/config.json"):
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                head_status, head_headers, head_body = self.request(path, "HEAD")
                self.assertEqual(head_status, status)
                self.assertEqual(head_headers["Content-Length"], headers["Content-Length"])
                self.assertEqual(head_body, b"")

    def test_auth_and_private_resources_are_denied(self):
        paths = (
            "/painel/", "/login/", "/api/auth/session", "/site/painel/",
            "/site/painel/index.html", "/site/login/index.html", "/site/api/auth/login",
            "/site/js/panel.js", "/site/js/auth.js", "/site/js/PANEL.js",
            "/site/js//panel.js", "/site/css/panel.css", "/site/css/auth.css",
            "/site/server.py", "/site/.git/config", "/site/data/.env.json",
            "/site/assets/private.js", "/site/assets/outside.js",
            "/site/assets/leak.png", "/site/data/private.json", "/site/data/backup.json",
            "/site/backend/auth.py", "/site/.runtime/content.sqlite3", "/site/js/unknown.js",
        )
        for path in paths:
            with self.subTest(path=path):
                for method in ("GET", "HEAD"):
                    status, _, body = self.request(path, method)
                    self.assertEqual(status, 404)
                    self.assertNotIn(b"PRIVATE", body)

    def test_traversal_and_directory_listings_are_denied(self):
        paths = (
            "/site/assets/../server.py", "/site/assets/%2e%2e/server.py",
            "/site/assets/%2e%2e/js/panel.js", "/site/assets/%5c..%5cserver.py",
            "/site/assets/", "/site/js/", "/site/data/", "/site/css/",
            "/site/assets/%00.jpg", "/site//js/app.js", "/site/assets/missing.jpg",
        )
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_legal_pages_load_directly_and_keep_links_in_public_preview(self):
        for route in ("privacidade", "cookies", "informacao-legal"):
            self.assertEqual(self.request(f"/site/{route}/")[0], 200)
            self.assertEqual(self.request(f"/site/{route}/index.html")[0], 200)
        status, headers, body = self.request("/site/privacidade/")
        self.assertIn(b'<base href="/site/privacidade/">', body)
        self.assertIn(b'href="/site/css/legal.css"', body)
        self.assertIn(b'href="/site/cookies/"', body)
        self.assertIn(b'src="/site/js/legal.js"', body)

    def test_service_is_read_only_and_framing_is_same_origin(self):
        status, headers, _ = self.request("/site/")
        self.assertEqual(headers["X-Frame-Options"], "SAMEORIGIN")
        self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Cache-Control"], "no-store")
        for method in ("POST", "PUT", "PATCH", "DELETE"):
            with self.subTest(method=method):
                status, headers, body = self.request("/api/auth/login", method)
                self.assertEqual(status, 405)
                self.assertEqual(headers["Allow"], "GET, HEAD")
                self.assertEqual(body, b"")

    def test_site_slash_redirect_preserves_query(self):
        status, headers, body = self.request("/site?loja=alpendurada")
        self.assertEqual(status, 302)
        self.assertEqual(headers["Location"], "/site/?loja=alpendurada")
        self.assertEqual(body, b"")


if __name__ == "__main__":
    unittest.main()
