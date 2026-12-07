"""Shared, explicit public resource policy for the site and phone preview."""

from pathlib import Path
from urllib.parse import unquote, urlsplit


PUBLIC_PAGES = {"404.html", "contactos/index.html", "trabalhe-connosco/index.html", "newsletter/index.html","index.html", "privacidade/index.html", "cookies/index.html", "informacao-legal/index.html"}
PUBLIC_DATA = {"data/config.json", "data/lojas.json", "data/folheto.json", "data/legal.json", "data/folheto-exemplo.pdf", "data/folheto-fornecido.pdf", "data/folheto.pdf"}
PUBLIC_JS = {f"js/{name}.js" for name in (
    "app", "content-store", "flyer-store", "gallery", "flyer-preview", "utils", "motion",
    "devplus-mark", "nearest", "viewer", "contact-dialog", "store-contact", "favorites", "icons",
    "store-map", "pdf-service", "legal", "forms", "transitions", "privacy-controls",
)}
PUBLIC_CSS = {f"css/{name}.css" for name in (
    "styles", "home", "motion", "devplus", "mobile", "gallery", "stores-mobile",
    "viewer-mobile", "fonts", "refinement", "legal", "communications", "transitions",
)}
AUTH_RESOURCES = {"login/index.html", "js/auth.js", "css/auth.css"}
PANEL_RESOURCES = {"painel/index.html", "js/panel.js", "js/content-client.js", "js/panel-pdf-preview.js", "css/panel.css", "js/panel-communications.js", "css/panel-communications.css"}
MEDIA_EXTENSIONS = {".png", ".jpg", ".jpeg", ".svg", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".otf"}
VENDOR_EXTENSIONS = MEDIA_EXTENSIONS | {".css", ".js", ".mjs"}
PRIVATE_PARTS = {"backups", "backup", "private", "secrets", "scripts", "logs", "tests", "backend", "runtime"}


def request_path(value):
    try:
        parsed = urlsplit(value)
        path = unquote(parsed.path, errors="strict")
    except (ValueError, UnicodeError):
        return None
    if parsed.scheme or parsed.netloc or not path.startswith("/") or "\\" in path or any(ord(char) < 32 or ord(char) == 127 for char in path):
        return None
    parts = path.split("/")
    if any(part.startswith(".") or part.lower() in PRIVATE_PARTS for part in parts if part):
        return None
    if any(not part for part in parts[1:-1]):
        return None
    return path


def resource_name(path):
    if path == "/":
        return "index.html"
    relative = path.lstrip("/")
    if path.endswith("/") or relative in {"login", "painel", "privacidade", "cookies", "informacao-legal", "contactos", "trabalhe-connosco", "newsletter"}:
        relative = relative.rstrip("/") + "/index.html"
    return relative


def allowed_resource(relative, include_auth=False):
    known = PUBLIC_PAGES | PUBLIC_DATA | PUBLIC_JS | PUBLIC_CSS
    if include_auth:
        known |= AUTH_RESOURCES | PANEL_RESOURCES
    if relative in known:
        return True
    parts = relative.split("/")
    if not parts or any(part.startswith(".") or part.lower() in PRIVATE_PARTS for part in parts):
        return False
    # Assets hold public photos, fonts and pinned browser libraries only. JSON,
    # HTML, SQL, archives and arbitrary scripts are never allowed here.
    if parts[0] == "assets" and len(parts) >= 2:
        if any(marker in relative.lower() for marker in (".bak", "backup", "secret", "credential")):
            return False
        suffix = Path(relative).suffix.lower()
        if parts[1] == "vendor":
            return suffix in VENDOR_EXTENSIONS
        return suffix in MEDIA_EXTENSIONS
    return False


def resource_root(root, relative):
    """Os recursos do painel vivem em `privado/` (ao lado de `public/`); os restantes em `root`."""
    return Path(root).resolve().parent / "privado" if relative in PANEL_RESOURCES else root


BASE_DATA = {"data/config.json", "data/lojas.json", "data/folheto.json", "data/legal.json"}


def data_file(root, relative):
    """Desde a Tarefa 5 os dados base vivem em `conteudo/base/` (ao lado de `public/`).

    Uma raiz com o seu próprio `data/<nome>` (as raízes temporárias dos testes) continua a usá-lo."""
    own = Path(root) / relative
    if relative in BASE_DATA and not own.is_file():
        return Path(root).resolve().parent / "conteudo" / "base" / Path(relative).name
    return own


def locate_resource(root, relative):
    """Caminho real de um recurso permitido (painel em `privado/`, dados base em `conteudo/base/`), ou None."""
    if relative in BASE_DATA:
        path = data_file(root, relative)
        return resolve_resource(path.parent, path.name)
    return resolve_resource(resource_root(root, relative), relative)


def resolve_resource(root, relative):
    root = Path(root).resolve()
    candidate = root.joinpath(relative)
    try:
        resource = candidate.resolve()
        if resource != candidate or not resource.is_relative_to(root) or not resource.is_file():
            return None
    except (OSError, ValueError):
        return None
    return resource
