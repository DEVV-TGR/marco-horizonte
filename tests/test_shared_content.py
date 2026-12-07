"""Optional server publication: validation, auth, isolation and recoverable data."""

import base64
import copy
import http.client
import json
import shutil
import tempfile
import threading
import unittest
from pathlib import Path

from backend.content import ContentError, ContentRepository
from server import create_server
from preview_mobile import build_server

SOURCE_ROOT = Path(__file__).resolve().parents[1]
PDF = b"%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n2 0 obj <</Type /Page>> endobj\n%%EOF\n"


class SharedContentTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name) / "site"
        self.root.mkdir()
        shutil.copytree(SOURCE_ROOT / "conteudo" / "base", self.root / "data")
        (self.root / "index.html").write_text("<html><head></head><body>Public site</body></html>")
        (self.root / "mobile-preview.html").write_text('<iframe src="/site/"></iframe>')
        self.data = Path(self.temporary.name) / "private-state"
        self.server = create_server(port=0, directory=self.root, content_mode="server", data_directory=self.data)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.store = copy.deepcopy(self.server.content.base_stores[0])
        self.flyer = {"titulo": "Folheto de teste", "inicio": "2026-10-13", "fim": "2026-10-20", "nomeFicheiro": "folheto.pdf", "paginas": 1}
        status, headers, _ = self.request("POST", "/api/auth/login", {"email": "adminlogin", "password": "123456"})
        self.assertEqual(status, 200)
        self.cookie = headers["Set-Cookie"].split(";", 1)[0]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.temporary.cleanup()

    def request(self, method, path, payload=None, authenticated=False, origin=None):
        headers = {}
        body = None
        if method in {"POST", "PUT", "DELETE"}:
            body = json.dumps(payload if payload is not None else {})
            headers.update({"Content-Type": "application/json", "Origin": origin or f"http://127.0.0.1:{self.server.server_port}"})
        if authenticated:
            headers["Cookie"] = self.cookie
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body, headers)
        response = connection.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return result

    def test_staff_publication_is_shared_and_authenticated_on_every_mutation(self):
        self.store["morada"] = "Rua publicada 42"
        self.assertEqual(self.request("PUT", "/api/content", {"store": self.store})[0], 401)
        self.assertEqual(self.request("PUT", "/api/content", {"store": self.store}, authenticated=True, origin="https://other.example")[0], 403)
        self.assertEqual(self.request("PUT", "/api/content", {"store": self.store}, authenticated=True)[0], 200)
        public = json.loads(self.request("GET", "/data/lojas.json")[2])
        self.assertEqual(public[0]["morada"], "Rua publicada 42")
        self.assertEqual(json.loads(self.request("GET", "/api/content", authenticated=True)[2])["stores"][0]["morada"], "Rua publicada 42")
        self.assertEqual(json.loads(self.request("GET", "/data/config.json")[2])["contentMode"], "server")
        self.assertEqual(self.request("GET", "/.runtime/content.sqlite3")[0], 404)
        self.request("POST", "/api/auth/logout", authenticated=True)
        self.assertEqual(self.request("PUT", "/api/content", {"store": self.store}, authenticated=True)[0], 401)

    def test_invalid_store_is_rejected_without_replacing_valid_content(self):
        self.server.content.save_stores({"store": self.store})
        for invalid in [dict(self.store, id="unknown"), dict(self.store, coordenadas={"lat": 1000, "lng": 0}), dict(self.store, nome=""), dict(self.store, password="do-not-publish"), dict(self.store, fotos=[{"src": "https://tracker.example/photo.jpg", "alt": "photo"}])]:
            with self.subTest(invalid=invalid.get("id")):
                self.assertEqual(self.request("PUT", "/api/content", {"store": invalid}, authenticated=True)[0], 400)
                self.assertEqual(self.server.content.content()["stores"][0], self.store)

    def test_every_store_accepts_the_address_review_field_sent_by_the_panel(self):
        for original in self.server.content.base_stores:
            store = copy.deepcopy(original)
            store["moradaPendente"] = store.get("moradaPendente", "")
            store["nome"] += " · teste local"
            with self.subTest(store=store["id"]):
                status, _, _ = self.request("PUT", "/api/content", {"store": store}, authenticated=True)
                self.assertEqual(status, 200)
                published = next(item for item in self.server.content.public_stores() if item["id"] == store["id"])
                self.assertEqual(published["nome"], store["nome"])
                self.assertEqual(published["moradaPendente"], store["moradaPendente"])

    def test_pdf_publication_and_atomic_import_do_not_erase_previous_work_on_failure(self):
        encoded = base64.b64encode(PDF).decode("ascii")
        self.assertEqual(self.request("PUT", "/api/flyer", {"flyer": self.flyer, "pdfBase64": encoded}, authenticated=True)[0], 200)
        self.assertEqual(self.request("GET", "/data/folheto-publicado.pdf")[2], PDF)
        self.assertEqual(json.loads(self.request("GET", "/data/folheto.json")[2])["titulo"], self.flyer["titulo"])
        self.server.content.save_stores({"store": self.store})
        changed = dict(self.store, morada="Replacement pending")
        invalid = {"stores": [changed], "flyer": self.flyer, "pdfBase64": base64.b64encode(b"not a PDF").decode("ascii")}
        self.assertEqual(self.request("POST", "/api/content/import", invalid, authenticated=True)[0], 400)
        self.assertEqual(self.server.content.content()["stores"][0], self.store)
        self.assertEqual(self.server.content.pdf(), PDF)
        self.assertEqual(self.request("POST", "/api/content/import", {"stores": [], "flyer": None}, authenticated=True)[0], 200)
        self.assertEqual(self.server.content.content()["stores"], [])
        self.assertIsNone(self.server.content.flyer())
        self.assertEqual(self.request("GET", "/data/folheto-publicado.pdf")[0], 404)

    def test_active_pdf_features_and_invalid_metadata_are_rejected(self):
        for value, pdf in [(dict(self.flyer, paginas=41), PDF), (dict(self.flyer, fim="2026-10-01"), PDF), (self.flyer, PDF.replace(b"/Catalog", b"/Catalog /OpenAction /JavaScript"))]:
            with self.assertRaises(ContentError):
                self.server.content.validate_flyer(value, base64.b64encode(pdf).decode("ascii"))

    def test_legacy_overnight_hours_and_holiday_exceptions_survive_publication_and_backup(self):
        self.store["horario"]["semana"]["5"] = [["22:00", "02:00"]]
        self.store["horario"]["excecoes"] = {"2026-12-25": [], "2026-12-31": [["20:00", "01:00"]], "2027-01-01": None}
        self.store["horario"]["feriadosConfirmados"] = True
        repository = self.server.content
        repository.save_stores({"store": self.store})
        self.assertEqual(repository.public_stores()[0]["horario"], self.store["horario"])
        backup = repository.backup(Path(self.temporary.name) / "overnight.sqlite3")
        repository.reset_stores({"all": True})
        repository.restore(backup)
        self.assertEqual(repository.public_stores()[0]["horario"], self.store["horario"])
        invalid = copy.deepcopy(self.store)
        invalid["horario"]["semana"]["5"] = [["22:00", "02:00"], ["01:00", "03:00"]]
        with self.assertRaises(ContentError):
            repository.validate_store(invalid)
        invalid = copy.deepcopy(self.store)
        invalid["horario"]["excecoes"] = {"2026-02-31": []}
        with self.assertRaises(ContentError):
            repository.validate_store(invalid)

    def test_database_survives_reopen_and_verified_backup_can_restore_it(self):
        repository = self.server.content
        repository.save_stores({"store": self.store})
        repository.save_flyer({"flyer": self.flyer, "pdfBase64": base64.b64encode(PDF).decode("ascii")})
        backup = repository.backup(Path(self.temporary.name) / "backup.sqlite3")
        repository.reset_stores({"all": True})
        repository.reset_flyer()
        repository.restore(backup)
        self.assertEqual(repository.public_stores()[0], self.store)
        self.assertEqual(repository.pdf(), PDF)
        reopened = ContentRepository(self.root, self.data)
        try:
            self.assertEqual(reopened.public_stores()[0], self.store)
            self.assertEqual(reopened.pdf(), PDF)
        finally:
            reopened.close()
        with self.assertRaises(ContentError):
            repository.backup(self.root / "public-backup.sqlite3")

    def test_mobile_reads_same_published_content_but_never_auth_or_write_apis(self):
        self.store["nome"] = "Published shop"
        self.server.content.save_stores({"store": self.store})
        mobile = build_server(port=0, root=self.root, content_mode="server", data_directory=self.data)
        thread = threading.Thread(target=mobile.serve_forever, daemon=True)
        thread.start()
        try:
            def request(path, method="GET"):
                connection = http.client.HTTPConnection("127.0.0.1", mobile.server_port, timeout=5)
                connection.request(method, path)
                response = connection.getresponse()
                result = response.status, response.read()
                connection.close()
                return result
            status, body = request("/site/data/lojas.json")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)[0]["nome"], "Published shop")
            self.assertEqual(request("/api/content")[0], 404)
            self.assertEqual(request("/site/api/content")[0], 404)
            self.assertEqual(request("/api/content", "PUT")[0], 405)
        finally:
            mobile.shutdown()
            mobile.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
