"""One T3 run. Fixed public destinations only. Never follow the guest redirect or send mail."""
from __future__ import annotations

import http.client
import os
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlsplit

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


class TrialPage(HTMLParser):
    """Only trust the redirect that the browser would take, never a URL inside JS or fallback copy."""
    def __init__(self):
        super().__init__()
        self.destinations = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "meta" and (attributes.get("http-equiv") or "").lower() == "refresh":
            _, _, location = (attributes.get("content") or "").partition(";url=")
            self.destinations.append(location)


def guest_redirect(location):
    try:
        dest = urlsplit(location)
        return ((dest.scheme, dest.netloc) in {("", ""), ("https", DOMAIN)} and dest.path == "/api/guest"
                and not dest.fragment and not location.startswith("//")
                and parse_qs(dest.query, keep_blank_values=True, strict_parsing=True)
                == {"redirect": ["/try"], "via": ["linkedin"]})
    except ValueError:
        return False


def check_links(fetch=fetch_public):
    status, location, page = fetch(TRIAL)
    trial = status in {302, 303, 307, 308} and guest_redirect(location)
    # Next can stream a refresh meta element in an HTTP 200 instead of setting Location.
    if status == 200:
        trial_page = TrialPage()
        trial_page.feed(page)
        trial = len(trial_page.destinations) == 1 and guest_redirect(trial_page.destinations[0])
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
            inbox = (f'Bandeja de la guía · Borradores verificados {len(result["drafts"])} · '
                     f'Hilos por revisar {result["check_manually"]}. Comprobar bajas y rebotes antes de actuar.')
        except (GmailError, KeyError, TypeError, ValueError, AttributeError):
            inbox = "Revisión incompleta. Conservar reservas y comprobar la bandeja antes de actuar. " + manual
    return Check(trial, comparison, inbox)
