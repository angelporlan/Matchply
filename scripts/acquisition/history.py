"""Read the Capter export once. No formula evaluation, links, notes or message bodies in outputs."""
from __future__ import annotations

import collections
import dataclasses
import datetime as dt
import posixpath
import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

MADRID = ZoneInfo("Europe/Madrid")
STAGES = {
    "contact": "Fecha contacto",
    "followup": "Fecha follow-up 1",
    "access": "Fecha entrega acceso",
    "feedback": "Fecha solicitud feedback",
}
REQUIRED = {"Lead ID", "Email/usuario", "Estado", "Canal", "Thread ID/URL",
            "No contactar", "Error/bloqueo", *STAGES.values()}


def label(value: str) -> str:
    return " ".join(unicodedata.normalize("NFC", value).strip().lower().split())


def address(value: str) -> Optional[str]:
    """Match consumer Gmail aliases only. Never rewrite a delivery address."""
    raw = value.strip().lower()
    if len(raw) > 254 or not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}", raw):
        return None
    local, domain = raw.split("@")
    if len(local) > 64 or local.startswith(".") or local.endswith(".") or ".." in raw:
        return None
    if not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part) for part in domain.split(".")):
        return None
    if domain in ("gmail.com", "googlemail.com"):
        local = local.split("+", 1)[0].replace(".", "")
        domain = "gmail.com"
    return f"{local}@{domain}" if local else None


def thread_id(value: str) -> Optional[str]:
    if value.startswith("https://mail.google.com/"):
        url = urlsplit(value)
        if not re.fullmatch(r"/mail/(?:u/\d+/)?", url.path):
            return None
        parts = url.fragment.split("/")
        if not ((len(parts) == 2 and parts[0] in ("sent", "all", "inbox"))
                or (len(parts) == 3 and parts[0] == "search")):
            return None
        value = parts[-1]
    if re.fullmatch(r"thread-f:\d{16,20}", value):
        return format(int(value[9:]), "x")
    match = re.fullmatch(r"(?:Gmail thread[: ]+)?([a-zA-Z0-9_-]{10,160})", value.strip(), re.IGNORECASE)
    return match[1] if match else None


def date_cell(value: str) -> Optional[str]:
    if not value:
        return None
    if re.fullmatch(r"\d{4,5}(?:\.\d+)?", value):
        date = dt.date(1899, 12, 30) + dt.timedelta(days=int(float(value)))
    elif re.match(r"^\d{4}-\d\d-\d\d(?:\b|T)", value):
        date = dt.date.fromisoformat(value[:10])
    else:
        raise ValueError("Fecha sin reconocer. Revisa las columnas de actividad.")
    return date.isoformat()


def xml(book: zipfile.ZipFile, name: str):
    data = book.read(name)
    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise ValueError("XML no compatible.")
    return ET.fromstring(data)


def sheets(book: zipfile.ZipFile):
    if len(book.infolist()) > 256 or sum(i.file_size for i in book.infolist()) > 48 * 1024**2:
        raise ValueError("Exportación demasiado grande.")
    names = book.namelist()
    if len(names) != len(set(names)):
        raise ValueError("Entradas de Excel duplicadas.")
    wb = xml(book, "xl/workbook.xml")
    props = wb.find("{*}workbookPr")
    if props is not None and props.get("date1904") in ("1", "true"):
        raise ValueError("El exportador debe usar las fechas estándar de Excel.")
    rels = {link.get("Id"): link.get("Target") for link in xml(book, "xl/_rels/workbook.xml.rels")
            if link.get("TargetMode") != "External"}
    paths = {}
    for item in wb.findall(".//{*}sheet"):
        name = item.get("name")
        key = item.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        if name in ("Hoja 1", "Config"):
            path = posixpath.normpath(posixpath.join("xl", rels.get(key, ""))).lstrip("/")
            if not re.fullmatch(r"xl/worksheets/[^/]+\.xml", path) or name in paths:
                raise ValueError("Hoja ambigua.")
            paths[name] = path
    if len(paths) != 2:
        raise ValueError("Faltan Hoja 1 o Config.")
    return paths


def cell_text(element):
    return "".join(
        node.text or "" for node in element.findall(".//{*}t"))


def read_rows(book, path, shared):
    for row in xml(book, path).findall("./{*}sheetData/{*}row"):
        values = {}
        for cell in row.findall("{*}c"):
            ref = re.fullmatch(r"([A-Z]{1,3})[0-9]+", cell.get("r", ""))
            if not ref or ref[1] in values:
                raise ValueError("Referencia de celda ambigua.")
            raw = cell.findtext("{*}v") or ""
            if cell.get("t") == "s":
                if not raw.isdigit() or int(raw) >= len(shared):
                    raise ValueError("Texto de celda inválido.")
                raw = shared[int(raw)]
            elif cell.get("t") == "inlineStr":
                raw = cell_text(cell)
            if raw.strip():
                values[ref[1]] = raw.strip()
        if values:
            yield int(row.get("r")), values


@dataclasses.dataclass(frozen=True)
class Record:
    lead: str
    mailbox: Optional[str]
    thread: Optional[str]
    state: str
    excluded: bool
    blocked: bool
    has_thread: bool
    activity: dict[str, str]

    @property
    def ready(self):
        return "listo para enviar" in self.state

    @property
    def touched(self):
        return self.has_thread or bool(self.activity)


@dataclasses.dataclass(frozen=True)
class Snapshot:
    records: list[Record]
    enabled: bool
    limit: int
    bounces: int

    def summary(self):
        records = self.records
        dates = collections.Counter(r.activity["contact"] for r in records if "contact" in r.activity)
        return {
            "rows": len(records),
            "addresses": len({r.mailbox for r in records if r.mailbox}),
            "excluded": sum(r.excluded for r in records),
            "threads": sum(r.has_thread for r in records),
            "thread_without_date": sum(r.has_thread and "contact" not in r.activity for r in records),
            "touched": sum(r.touched for r in records),
            "ready": sum(r.ready for r in records),
            "ready_touched": sum(r.ready and r.touched for r in records),
            "ready_held_unsent": sum(r.ready and not r.touched and r.blocked for r in records),
            "monthly": dict(sorted(collections.Counter(day[:7] for day in dates.elements()).items())),
            "days_with_contact": len(dates),
            "days_at_limit": sum(n >= self.limit for n in dates.values()),
            "after_followup": sum("followup" in r.activity and "access" in r.activity and
                                  r.activity["access"] >= r.activity["followup"] for r in records),
            **{stage: sum(stage in r.activity for r in records) for stage in STAGES},
        }


def parse_record(get):
    lead = get("Lead ID")
    if not re.fullmatch(r"MP-\d{4,10}", lead):
        raise ValueError("Falta un Lead ID de Capter válido.")
    mailbox = address(get("Email/usuario"))
    if label(get("Canal")).startswith("email") and not mailbox:
        raise ValueError(f"{lead} tiene una dirección ambigua.")
    state = label(get("Estado"))
    thread = get("Thread ID/URL")
    excluded = label(get("No contactar")) not in ("", "no", "false", "0")
    blocked = excluded or bool(re.search(r"descartad|no interesad|rechaz|baja|rebot|spam", state))
    if "listo para enviar" in state and get("Error/bloqueo") and not thread:
        blocked = True
    activity = {}
    for stage, header in STAGES.items():
        date = date_cell(get(header))
        if date:
            activity[stage] = date
    return Record(lead, mailbox, thread_id(thread), state, excluded, blocked, bool(thread), activity)


def read_snapshot(path: Path) -> Snapshot:
    with zipfile.ZipFile(path) as book:
        paths = sheets(book)
        shared = [cell_text(si) for si in xml(book, "xl/sharedStrings.xml")] if "xl/sharedStrings.xml" in book.namelist() else []
        config = {}
        for _, row in read_rows(book, paths["Config"], shared):
            key = row.get("A")
            if key in config:
                raise ValueError("Configuración duplicada.")
            config[key] = row.get("B", "")
        mode = config.get("modo_envio")
        if mode not in ("ACTIVO", "PAUSADO"):
            raise ValueError("Revisa modo_envio.")
        def cap(name, maximum):
            raw = config.get(name, "")
            if not re.fullmatch(r"[1-9]\d{0,4}(?:\.0+)?", raw):
                raise ValueError(f"Revisa {name}.")
            return min(maximum, int(float(raw)))

        headers, records, seen = {}, [], set()
        for number, row in read_rows(book, paths["Hoja 1"], shared):
            if not headers:
                if "Lead ID" not in row.values():
                    continue
                headers = {title: col for col, title in row.items() if title in REQUIRED}
                if set(headers) != REQUIRED or len([v for v in row.values() if v in REQUIRED]) != len(REQUIRED):
                    raise ValueError("Cabeceras incompletas o duplicadas.")
                continue
            if not any(row.get(col) for col in headers.values()):
                continue
            record = parse_record(lambda header: row.get(headers[header], ""))
            if record.lead in seen:
                raise ValueError(f"Lead ID repetido en la fila {number}.")
            records.append(record)
            seen.add(record.lead)
        if not records:
            raise ValueError("Exportación sin contactos.")
        return Snapshot(records, mode == "ACTIVO", cap("max_envios_dia", 10), cap("max_rebotes_dia", 3))
