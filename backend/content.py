"""Optional, private SQLite persistence for published shop content and one PDF.

The browser demo stays local unless MH_CONTENT_MODE=server is explicitly set.
No account, session, IP address or searched location is stored in this database.
"""

import base64
import binascii
import json
import math
import re
import sqlite3
import threading
from datetime import date, datetime, timezone
from pathlib import Path

from backend.files import data_file


MAX_PDF_BYTES = 30 * 1024 * 1024
MAX_PDF_PAGES = 40
CONTENT_BODY_LIMIT = 4 * ((MAX_PDF_BYTES + 2) // 3) + 1024 * 1024
STORE_BODY_LIMIT = 256 * 1024


class ContentError(ValueError):
    pass


def timestamp():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def text(value, label, maximum, required=False):
    if not isinstance(value, str) or len(value) > maximum or (required and not value.strip()) or any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        raise ContentError(f"Verifique {label}.")
    try:
        value.encode("utf-8")
    except UnicodeError as error:
        raise ContentError(f"Verifique {label}.") from error
    return value


def validate_slots(slots):
    """Preserve closed/unknown days and overnight periods from the old schema."""
    if slots is None:
        return
    if not isinstance(slots, list) or len(slots) > 24:
        raise ContentError("Verifique os períodos do horário.")
    intervals = []
    for slot in slots:
        if not isinstance(slot, list) or len(slot) != 2 or any(not isinstance(part, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", part) for part in slot):
            raise ContentError("Verifique os períodos do horário.")
        start, end = [int(part[:2]) * 60 + int(part[3:]) for part in slot]
        if start == end:
            raise ContentError("A abertura e o fecho devem ter horas diferentes.")
        if end < start:
            end += 24 * 60
        for previous_start, previous_end in intervals:
            if any(start < previous_end + offset and end > previous_start + offset for offset in (-1440, 0, 1440)):
                raise ContentError("Os períodos do horário não podem sobrepor-se.")
        intervals.append((start, end))


class ContentRepository:
    def __init__(self, root, data_directory):
        self.root = Path(root).resolve()
        self.base_stores = read_json(data_file(self.root, "data/lojas.json"))
        self.base_flyer = read_json(data_file(self.root, "data/folheto.json"))
        self.base_by_id = {store["id"]: store for store in self.base_stores}
        self.service_ids = {item["id"] for item in read_json(data_file(self.root, "data/config.json")).get("servicosCatalogo", [])}
        directory = Path(data_directory).expanduser().resolve()
        if directory == self.root or directory.is_relative_to(self.root) and directory != self.root / ".runtime":
            raise ContentError("MH_DATA_DIR deve ficar fora da raiz pública ou em .runtime.")
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.path = directory / "content.sqlite3"
        self.lock = threading.RLock()
        self.connection = sqlite3.connect(self.path, check_same_thread=False)
        self.connection.execute("PRAGMA journal_mode=WAL")
        self.connection.executescript("""
            CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS flyer (id INTEGER PRIMARY KEY CHECK(id=1), metadata TEXT NOT NULL, pdf BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), updated_at TEXT);
            INSERT OR IGNORE INTO state(id, updated_at) VALUES (1, NULL);
        """)
        self.connection.commit()
        self.path.chmod(0o600)

    def close(self):
        with self.lock:
            self.connection.close()

    def validate_store(self, value):
        if not isinstance(value, dict) or not isinstance(value.get("id"), str) or value["id"] not in self.base_by_id:
            raise ContentError("A loja indicada não existe.")
        base = self.base_by_id[value["id"]]
        permitted = set(base) | {"confirmada", "coordenadasFonte", "verificadoEm", "notaDados", "moradaPendente"}
        if set(value) - permitted:
            raise ContentError("A loja contém campos não previstos.")
        for field, maximum, required in (("nome", 100, True), ("morada", 240, True), ("descricao", 600, False), ("telefone", 30, False), ("email", 150, False)):
            text(value.get(field), field, maximum, required)
        coords = value.get("coordenadas")
        if not isinstance(coords, dict) or set(coords) != {"lat", "lng"}:
            raise ContentError("Verifique as coordenadas da loja.")
        for field, maximum in (("lat", 90), ("lng", 180)):
            number = coords[field]
            if isinstance(number, bool) or not isinstance(number, (int, float)) or not math.isfinite(number) or abs(number) > maximum:
                raise ContentError("Verifique as coordenadas da loja.")
        services = value.get("servicos")
        if not isinstance(services, list) or len(services) > 30 or any(not isinstance(item, str) or item not in self.service_ids for item in services):
            raise ContentError("Verifique os serviços da loja.")
        photos = value.get("fotos")
        if not isinstance(photos, list) or len(photos) > 40:
            raise ContentError("Verifique as fotografias da loja.")
        for photo in photos:
            if not isinstance(photo, dict):
                raise ContentError("Verifique as fotografias da loja.")
            source = text(photo.get("src"), "o caminho da fotografia", 500, True)
            if not source.startswith("assets/") or ".." in source.split("/") or "\\" in source or ":" in source or "?" in source or "#" in source:
                raise ContentError("As fotografias devem usar os recursos públicos locais.")
            text(photo.get("alt"), "a descrição da fotografia", 600)
            if set(photo) - {"src", "alt", "legenda", "srcset", "sizes", "width", "height", "recorte"}:
                raise ContentError("A fotografia contém campos não previstos.")
            for field in ("legenda", "sizes", "recorte"):
                if field in photo:
                    text(photo[field], "os dados da fotografia", 600)
            for field in ("width", "height"):
                if field in photo and (isinstance(photo[field], bool) or not isinstance(photo[field], int) or not 1 <= photo[field] <= 20000):
                    raise ContentError("Verifique as dimensões da fotografia.")
            if "srcset" in photo:
                text(photo["srcset"], "as variantes da fotografia", 3000)
                if any(not re.fullmatch(r"assets/[A-Za-z0-9_./-]+\s+[1-9][0-9]*w", part.strip()) or ".." in part.split("/") for part in photo["srcset"].split(",")):
                    raise ContentError("As variantes da fotografia devem usar recursos locais.")
        schedule = value.get("horario")
        if isinstance(schedule, dict) and (set(schedule) - set(base["horario"]) or schedule.get("fuso", "Europe/Lisbon") != "Europe/Lisbon"):
            raise ContentError("Verifique os dados do horário.")
        week = schedule.get("semana") if isinstance(schedule, dict) else None
        if not isinstance(week, dict) or set(week) != {str(day) for day in range(7)}:
            raise ContentError("Preencha os sete dias do horário.")
        for slots in week.values():
            validate_slots(slots)
        exceptions = schedule.get("excecoes", base["horario"].get("excecoes", {}))
        if not isinstance(exceptions, dict) or len(exceptions) > 366:
            raise ContentError("Verifique as exceções ao horário.")
        for day, slots in exceptions.items():
            try:
                if date.fromisoformat(day).isoformat() != day:
                    raise ValueError()
            except (ValueError, TypeError):
                raise ContentError("Use datas ISO válidas nas exceções ao horário.")
            validate_slots(slots)
        if not isinstance(schedule.get("feriadosConfirmados", base["horario"].get("feriadosConfirmados", False)), bool):
            raise ContentError("Verifique a confirmação dos horários de feriado.")
        # Immutable identity/deep links always come from the existing source data.
        for field in ("coordenadasFonte", "notaDados", "servicosIntro", "moradaPendente"):
            if field in value:
                text(value[field], field, 2000)
        if "confirmada" in value and not isinstance(value["confirmada"], bool):
            raise ContentError("Verifique a confirmação dos dados da loja.")
        if "verificadoEm" in value:
            try:
                date.fromisoformat(value["verificadoEm"])
            except (ValueError, TypeError):
                raise ContentError("Verifique a data de revisão da loja.")
        for field in ("mapsUrl", "mapsPesquisa"):
            if field in value:
                text(value[field], "a ligação do mapa", 3000)
                if not value[field].startswith("https://www.google.com/maps/"):
                    raise ContentError("Use a ligação do mapa da loja.")
        result = {**base, **value, "id": base["id"], "slug": base["slug"], "fontes": base.get("fontes", []),
                  "horario": {**base["horario"], **schedule, "semana": week, "excecoes": exceptions}}
        try:
            encoded = json.dumps(result, ensure_ascii=False, allow_nan=False).encode("utf-8")
        except (ValueError, TypeError, UnicodeError) as error:
            raise ContentError("Os dados da loja não são válidos.") from error
        if len(encoded) > 32 * 1024:
            raise ContentError("Os dados da loja excedem o limite permitido.")
        return result

    def validate_stores(self, values):
        if not isinstance(values, list) or len(values) > len(self.base_stores):
            raise ContentError("Verifique a lista de lojas.")
        stores = [self.validate_store(value) for value in values]
        if len({store["id"] for store in stores}) != len(stores):
            raise ContentError("A lista contém lojas repetidas.")
        return stores

    def validate_flyer(self, value, encoded):
        if not isinstance(value, dict):
            raise ContentError("Verifique os dados do folheto.")
        title = text(value.get("titulo"), "o título do folheto", 150, True)
        filename = text(value.get("nomeFicheiro", "folheto.pdf"), "o nome do ficheiro", 200, True)
        filename = Path(filename.replace("\\", "/")).name
        if not filename.lower().endswith(".pdf"):
            raise ContentError("O folheto deve ser um ficheiro PDF.")
        try:
            start, end = date.fromisoformat(value["inicio"]), date.fromisoformat(value["fim"])
        except (KeyError, ValueError, TypeError):
            raise ContentError("Verifique a validade do folheto.")
        if end < start:
            raise ContentError("O fim da validade deve ser posterior ao início.")
        pages = value.get("paginas")
        if isinstance(pages, bool) or not isinstance(pages, int) or not 1 <= pages <= MAX_PDF_PAGES:
            raise ContentError("O folheto admite até 40 páginas.")
        if not isinstance(encoded, str) or len(encoded) > 4 * ((MAX_PDF_BYTES + 2) // 3):
            raise ContentError("O folheto admite PDF até 30 MB.")
        try:
            pdf = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            raise ContentError("O ficheiro PDF não é válido.")
        if not pdf or len(pdf) > MAX_PDF_BYTES or not pdf.startswith(b"%PDF-") or b"%%EOF" not in pdf[-2048:]:
            raise ContentError("O ficheiro PDF não é válido.")
        # This rejects common active PDF features; it is not a malware scanner.
        if re.search(rb"/(?:JavaScript|JS|Launch|EmbeddedFiles|RichMedia|OpenAction|AA)\b", pdf):
            raise ContentError("Use um PDF sem scripts, anexos ou ações automáticas.")
        visible_pages = len(re.findall(rb"/Type\s*/Page\b", pdf))
        if visible_pages > MAX_PDF_PAGES:
            raise ContentError("O folheto admite até 40 páginas.")
        metadata = {"titulo": title, "inicio": start.isoformat(), "fim": end.isoformat(), "nomeFicheiro": filename,
                    "paginas": pages, "tamanho": len(pdf), "caminho": "data/folheto-publicado.pdf", "exemplo": False, "updatedAt": timestamp()}
        return metadata, pdf

    def content(self):
        with self.lock:
            stores = [json.loads(row[0]) for row in self.connection.execute("SELECT value FROM stores ORDER BY id")]
            updated = self.connection.execute("SELECT updated_at FROM state WHERE id=1").fetchone()[0]
        return {"mode": "server", "version": 1, "stores": stores, "updatedAt": updated}

    def public_stores(self):
        overrides = {store["id"]: store for store in self.content()["stores"]}
        return [overrides.get(store["id"], store) for store in self.base_stores]

    def flyer(self):
        with self.lock:
            row = self.connection.execute("SELECT metadata FROM flyer WHERE id=1").fetchone()
        return json.loads(row[0]) if row else None

    def public_flyer(self):
        return {**self.base_flyer, **(self.flyer() or {})}

    def pdf(self):
        with self.lock:
            row = self.connection.execute("SELECT pdf FROM flyer WHERE id=1").fetchone()
        return row[0] if row else None

    def _touch(self):
        self.connection.execute("UPDATE state SET updated_at=? WHERE id=1", (timestamp(),))

    def save_stores(self, payload):
        single = "store" in payload
        stores = [self.validate_store(payload["store"])] if single else self.validate_stores(payload.get("stores"))
        with self.lock, self.connection:
            if not single:
                self.connection.execute("DELETE FROM stores")
            self.connection.executemany("INSERT OR REPLACE INTO stores(id, value) VALUES (?, ?)", [(store["id"], json.dumps(store, ensure_ascii=False, allow_nan=False)) for store in stores])
            self._touch()
        return self.content()

    def reset_stores(self, payload):
        if payload.get("all") is not True and (not isinstance(payload.get("id"), str) or payload["id"] not in self.base_by_id):
            raise ContentError("Indique a loja a repor.")
        with self.lock, self.connection:
            if payload.get("all") is True:
                self.connection.execute("DELETE FROM stores")
            else:
                self.connection.execute("DELETE FROM stores WHERE id=?", (payload["id"],))
            self._touch()
        return self.content()

    def save_flyer(self, payload):
        metadata, pdf = self.validate_flyer(payload.get("flyer"), payload.get("pdfBase64"))
        with self.lock, self.connection:
            self.connection.execute("INSERT OR REPLACE INTO flyer(id, metadata, pdf) VALUES (1, ?, ?)", (json.dumps(metadata, ensure_ascii=False), pdf))
            self._touch()
        return {"flyer": metadata}

    def reset_flyer(self):
        with self.lock, self.connection:
            self.connection.execute("DELETE FROM flyer")
            self._touch()
        return {"flyer": None}

    def import_browser_content(self, payload):
        stores = self.validate_stores(payload.get("stores"))
        flyer = None
        if payload.get("flyer") is not None:
            flyer = self.validate_flyer(payload.get("flyer"), payload.get("pdfBase64"))
        # Validation completes before beginning the transaction. Either the
        # selected shop data and PDF are published together, or none is changed.
        with self.lock, self.connection:
            self.connection.execute("DELETE FROM stores")
            self.connection.executemany("INSERT INTO stores(id, value) VALUES (?, ?)", [(store["id"], json.dumps(store, ensure_ascii=False)) for store in stores])
            if flyer:
                metadata, pdf = flyer
                self.connection.execute("INSERT OR REPLACE INTO flyer(id, metadata, pdf) VALUES (1, ?, ?)", (json.dumps(metadata, ensure_ascii=False), pdf))
            else:
                self.connection.execute("DELETE FROM flyer")
            self._touch()
        return {"content": self.content(), "flyer": self.flyer()}

    def backup(self, destination):
        destination = Path(destination).expanduser().resolve()
        if destination == self.path or destination.is_relative_to(self.root):
            raise ContentError("Guarde a cópia de segurança fora da raiz pública e do ficheiro ativo.")
        destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        if destination.exists():
            raise ContentError("O destino da cópia já existe; use outro nome.")
        with self.lock, sqlite3.connect(destination) as target:
            self.connection.backup(target)
            if target.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ContentError("Não foi possível verificar a cópia de segurança.")
        destination.chmod(0o600)
        return destination

    def restore(self, source):
        source = Path(source).expanduser().resolve()
        if source == self.path or not source.is_file():
            raise ContentError("Indique uma cópia de segurança válida diferente do ficheiro ativo.")
        with sqlite3.connect(f"file:{source.as_posix()}?mode=ro", uri=True) as backup:
            if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ContentError("A cópia de segurança não passou a verificação.")
            try:
                stores = self.validate_stores([json.loads(row[0]) for row in backup.execute("SELECT value FROM stores")])
                row = backup.execute("SELECT metadata, pdf FROM flyer WHERE id=1").fetchone()
                flyer = None
                if row:
                    flyer = self.validate_flyer(json.loads(row[0]), base64.b64encode(row[1]).decode("ascii"))
                backup.execute("SELECT updated_at FROM state WHERE id=1").fetchone()
            except (sqlite3.DatabaseError, json.JSONDecodeError) as error:
                raise ContentError("A cópia não tem o formato de conteúdo previsto.") from error
            # Restore validated application records, never executable SQLite
            # schema/triggers from a supplied backup file.
            with self.lock, self.connection:
                self.connection.execute("DELETE FROM stores")
                self.connection.executemany("INSERT INTO stores(id, value) VALUES (?, ?)", [(store["id"], json.dumps(store, ensure_ascii=False)) for store in stores])
                self.connection.execute("DELETE FROM flyer")
                if flyer:
                    metadata, pdf = flyer
                    self.connection.execute("INSERT INTO flyer(id, metadata, pdf) VALUES (1, ?, ?)", (json.dumps(metadata, ensure_ascii=False), pdf))
                self._touch()
        return self.content()
