#!/usr/bin/env python3
"""Read-only local phone preview. Panel, authentication and write APIs stay isolated.

Run: python3 preview_mobile.py --port 8012
Set the same MH_CONTENT_MODE=server / MH_DATA_DIR as the main service to preview
published content. Browser-local edits remain specific to each origin.
"""

import argparse
import json
import mimetypes
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from backend.content import ContentRepository, read_json
from backend.files import allowed_resource, data_file, locate_resource, request_path, resource_name

ROOT = Path(__file__).resolve().parent / "public"


class MobileHTTPServer(ThreadingHTTPServer):
    def server_close(self):
        super().server_close()
        content = getattr(self, "content", None)
        if content:
            content.close()
            self.content = None


class MobilePreviewHandler(BaseHTTPRequestHandler):
    """Serve the public resource policy only; never permit writes or auth routes."""

    def log_message(self, format, *args):
        # This preview does not retain IPs, URLs or the visitor's search text.
        pass

    def do_GET(self):
        self._serve(head=False)

    def do_HEAD(self):
        self._serve(head=True)

    def do_POST(self):
        self.send_response(405)
        self.send_header("Allow", "GET, HEAD")
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_PUT = do_POST
    do_PATCH = do_POST
    do_DELETE = do_POST

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _dynamic_content(self, relative, root):
        repository = getattr(self.server, "content", None)
        if relative == "data/config.json":
            if locate_resource(root, relative) is None:
                return None
            config = read_json(data_file(root, relative))
            return json.dumps({**config, "contentMode": "server" if repository else "local"}, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
        if not repository:
            return None
        if relative == "data/lojas.json":
            return json.dumps(repository.public_stores(), ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
        if relative == "data/folheto.json":
            return json.dumps(repository.public_flyer(), ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
        if relative == "data/folheto-publicado.pdf":
            pdf = repository.pdf()
            return (pdf, "application/pdf") if pdf else None
        return None

    def _serve(self, head):
        path = request_path(self.path)
        if not path:
            self.send_error(404)
            return
        parsed = urlsplit(self.path)
        if path == "/site":
            self.send_response(302)
            self.send_header("Location", "/site/" + ("?" + parsed.query if parsed.query else ""))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/":
            relative = "mobile-preview.html"
        elif path.startswith("/site/"):
            relative = resource_name(path[len("/site"):])
            dynamic_pdf = relative == "data/folheto-publicado.pdf" and getattr(self.server, "content", None)
            if not allowed_resource(relative) and not dynamic_pdf:
                self.send_error(404)
                return
        else:
            self.send_error(404)
            return

        root = self.server.preview_root.resolve()
        dynamic = self._dynamic_content(relative, root)
        if dynamic:
            content, mime = dynamic
        else:
            resource = locate_resource(root, relative)
            if not resource:
                self.send_error(404)
                return
            try:
                content = resource.read_bytes()
            except OSError:
                self.send_error(404)
                return
            mime = mimetypes.guess_type(resource.name)[0] or "application/octet-stream"
            if resource.suffix.lower() in {".html", ".css", ".js", ".mjs", ".json", ".svg"}:
                mime += "; charset=utf-8"
            if resource.suffix.lower() == ".html" and relative != "mobile-preview.html":
                directory = relative.rsplit("/", 1)[0] + "/" if "/" in relative else ""
                base = f'<head>\n<base href="/site/{directory}">'.encode("utf-8")
                content = content.replace(b"<head>", base, 1)
                # Legal pages use normal site-root URLs; keep their links inside
                # the isolated public preview and preserve deep-link refresh.
                for attribute in (b'href="/', b'src="/'):
                    content = content.replace(attribute, attribute + b"site/")
                content = content.replace(b'/site/site/', b'/site/')

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        if not head:
            self.wfile.write(content)


def build_server(port=8012, root=ROOT, content_mode="local", data_directory=None):
    if content_mode not in {"local", "server"}:
        raise ValueError("MH_CONTENT_MODE deve ser local ou server.")
    repository = ContentRepository(root, data_directory or Path(root) / ".runtime") if content_mode == "server" else None
    try:
        server = MobileHTTPServer(("127.0.0.1", port), MobilePreviewHandler)
    except Exception:
        if repository:
            repository.close()
        raise
    server.preview_root, server.content = Path(root), repository
    server.daemon_threads = True
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8012)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port deve estar entre 1 e 65535.")
    try:
        server = build_server(args.port, content_mode=os.environ.get("MH_CONTENT_MODE", "local"), data_directory=os.environ.get("MH_DATA_DIR"))
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(f"Vista móvel: http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
