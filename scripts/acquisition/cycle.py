"""One T3 run. Fixed public destinations only. Never follow the guest redirect or send mail."""
from __future__ import annotations

import http.client
import os
from dataclasses import dataclass
from urllib.parse import urlsplit

from .gmail import Gmail, GmailError, inbox_url, review

DOMAIN = "matchply.com"
TRIAL = "/try?via=linkedin"
COMPARISON = "/comparar-ofertas?via=linkedin"


@dataclass(frozen=True)
class Check:
    trial: bool
    comparison: bool
    inbox: str


def fetch_public(path):
    conn = http.client.HTTPSConnection(DOMAIN, timeout=5)
    try:
        conn.request("GET", path, headers={"Accept": "text/html", "User-Agent": "Matchply/1.0 link check"})
        response = conn.getresponse()
        return response.status, response.getheader("Location", ""), response.read(500_000).decode("utf-8", "replace")
    except (OSError, http.client.HTTPException):
        return 0, "", ""
    finally:
        conn.close()


def check_links(fetch=fetch_public):
    status, location, page = fetch(TRIAL)
    # Next may stream NEXT_REDIRECT inside an HTTP 200 instead of setting Location.
    trial = status == 200 and "/api/guest?redirect=/try" in page and "via=linkedin" in page
    if status in {302, 303, 307, 308}:
        try:
            dest = urlsplit(location)
            trial = (dest.scheme, dest.netloc) in {("", ""), ("https", DOMAIN)} and dest.path == "/api/guest" and "via=linkedin" in dest.query.split("&")
        except ValueError:
            trial = False
    if not trial:
        return False, False
    status, _, page = fetch(COMPARISON)
    return True, status == 200 and all(marker in page for marker in ('id="job-a"', 'id="job-b"', 'id="job-terms"'))


def run_cycle(ledger, fetch=fetch_public, gmail=Gmail):
    trial, comparison = check_links(fetch)
    manual = f"[Revisar solicitudes en Gmail]({inbox_url()}). Contrastar también los hilos anteriores del fundador."
    if not os.getenv("MATCHPLY_GMAIL_TOKEN", "").strip():
        inbox = "Sin sesión de API. " + manual
    elif not ledger.get("snapshot"):
        inbox = "Pendiente de importar el historial. " + manual
    else:
        try:
            result = review(ledger, gmail())
            inbox = (f'Bandeja de la guía · {len(result["drafts"])} borradores comprobados y '
                     f'{result["check_manually"]} hilos por revisar. Comprobar bajas y rebotes antes de actuar.')
        except (GmailError, KeyError, TypeError, ValueError, AttributeError):
            inbox = "Revisión incompleta. Conservar reservas y comprobar la bandeja antes de actuar. " + manual
    return Check(trial, comparison, inbox)
