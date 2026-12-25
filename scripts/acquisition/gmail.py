"""One-off Gmail intake and replies. Only accept the exact requests published by the app."""
from __future__ import annotations

import base64
import datetime as dt
import http.client
import json
import os
import re
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import getaddresses
from pathlib import Path
from urllib.parse import quote, urlencode

from .history import MADRID, address
from .ledger import WINDOW
from .replies import reserve, settle, stage

INVITE = json.loads((Path(__file__).resolve().parents[2] / "src/lib/acquisition-mail.json").read_text())
BASE = "/gmail/v1/users/me/"


def inbox_search():
    subjects = " ".join('subject:"' + INVITE[lang]["subject"] + '"' for lang in ("es", "en"))
    return "in:inbox newer_than:7d {" + subjects + "}"


def inbox_url():
    account = urlencode({"authuser": INVITE["to"]})
    return f"https://mail.google.com/mail/?{account}#search/{quote(inbox_search(), safe='')}"


class GmailError(Exception):
    pass


class Gmail:
    def __init__(self):
        self.token = os.environ.get("MATCHPLY_GMAIL_TOKEN", "").strip()
        if not self.token:
            raise GmailError("Sin sesión de API. Revisa las solicitudes desde Gmail en Chrome.")

    def call(self, endpoint, query=None, payload=None):
        conn = http.client.HTTPSConnection("gmail.googleapis.com", timeout=12)
        try:
            path = BASE + endpoint + ("?" + urlencode(query) if query else "")
            body = json.dumps(payload).encode() if payload is not None else None
            conn.request("POST" if body else "GET", path, body=body, headers={
                "Authorization": "Bearer " + self.token, "Content-Type": "application/json",
            })
            response = conn.getresponse()
            raw = response.read(2_000_001)
            if response.status != 200 or len(raw) > 2_000_000:
                raise GmailError(f"Gmail respondió {response.status}. Verifica la bandeja sin reenviar.")
            return json.loads(raw)
        except (OSError, http.client.HTTPException, ValueError):
            raise GmailError("Gmail no respondió de forma verificable.") from None
        finally:
            conn.close()

    def candidates(self):
        if self.call("profile").get("emailAddress", "").casefold() != INVITE["to"]:
            raise GmailError("La cuenta conectada no es la de atención de Matchply.")
        # No unread filter: drafts survive a browser read. No access to other subjects.
        query = {"q": inbox_search(), "maxResults": 25}
        for _ in range(4):
            page = self.call("threads", query)
            for item in page.get("threads", []):
                if re.fullmatch(r"[a-f0-9]{10,32}", item.get("id", "")):
                    yield item["id"]
            if not page.get("nextPageToken"):
                return
            query["pageToken"] = page["nextPageToken"]
        raise GmailError("Bandeja incompleta. Revisa las solicitudes anteriores antes de continuar.")

    def read(self, thread, now):
        data = self.call("threads/" + thread, {"format": "full"})
        request = verified_request(data, thread, now)
        if not request:
            return None
        evidence, _, _ = request
        email = evidence["email"]
        # A reply, bounce, opt-out or a different conversation forces manual reconciliation.
        search = self.call("messages", {
            "q": f"in:anywhere {{from:{email} to:{email}}}", "maxResults": 2, "includeSpamTrash": "true",
        })
        matches = search.get("messages", [])
        if len(matches) != 1 or matches[0].get("id") != data["messages"][0]["id"] or search.get("nextPageToken"):
            return None
        return request


def verified_request(data, thread, now):
    if data.get("id") != thread or len(data.get("messages", [])) != 1:
        return None
    original = data["messages"][0]
    labels = set(original.get("labelIds", []))
    if "INBOX" not in labels or labels & {"SENT", "SPAM", "TRASH", "DRAFT"}:
        return None
    if original.get("threadId") != thread or not original.get("id"):
        return None
    payload = original.get("payload", {})
    headers = {}
    for header in payload.get("headers", []):
        key = header["name"].casefold()
        if key in {"from", "to", "subject", "message-id", "reply-to", "cc", "bcc", "list-id",
                   "auto-submitted", "precedence", "in-reply-to", "references"}:
            if key in headers or key not in {"from", "to", "subject", "message-id"}:
                return None
            headers[key] = header["value"]
    senders, recipients = (getaddresses([headers.get(name, "")]) for name in ("from", "to"))
    if len(senders) != 1 or len(recipients) != 1:
        return None
    sender = senders[0][1].lower()
    if not address(sender) or address(sender) == address(INVITE["to"]) or not re.fullmatch(r"[\w.+-]+@[\w.-]+", sender):
        return None
    if recipients[0][1].lower() != INVITE["to"]:
        return None
    reference = headers.get("message-id", "")
    if not re.fullmatch(r"<[a-zA-Z0-9._+=-]+@[a-zA-Z0-9.-]+>", reference):
        return None
    parts = payload.get("parts", []) if payload.get("mimeType") == "multipart/alternative" else [payload]
    plain = [p for p in parts if p.get("mimeType") == "text/plain" and not p.get("filename")]
    if len(plain) != 1 or any(p.get("filename") for p in parts):
        return None
    try:
        raw = plain[0]["body"]["data"]
        if len(raw) > 1200:
            return None
        text = base64.b64decode(raw + "=" * (-len(raw) % 4), altchars=b"-_", validate=True).decode().strip()
        received = dt.datetime.fromtimestamp(int(original["internalDate"]) / 1000, tz=dt.timezone.utc)
    except (ValueError, KeyError, TypeError, OverflowError, OSError):
        return None
    if not dt.timedelta(0) <= now - received <= WINDOW:
        return None
    for language in ("es", "en"):
        invite = INVITE[language]
        if headers.get("subject") == invite["subject"] and " ".join(text.split()) == invite["body"]:
            evidence = {"email": sender, "thread": thread, "mailbox": "support", "received": received.isoformat(),
                        "checked": now.isoformat(), "inbound": invite["body"], "last": "requester", "already_sent": False}
            return evidence, invite["subject"], reference
    return None


def review(ledger, api, clock=lambda: dt.datetime.now(MADRID)):
    held, ready = 0, []
    for thread in api.candidates():
        request = api.read(thread, clock())
        if not request:
            held += 1
            continue
        try:
            draft = stage(ledger, request[0], clock())
        except ValueError:
            held += 1
            continue
        ready.append(draft["contact"])
    return {"drafts": ready, "check_manually": held}


def send_one(ledger, api, contact, clock=lambda: dt.datetime.now(MADRID)):
    """Never send a batch. All reads and message construction precede the durable reservation."""
    row = ledger.db.execute("""SELECT thread_key FROM contact JOIN request ON request.contact=contact.id
        WHERE id=? AND state='draft' AND mailbox='support'""", (contact,)).fetchone()
    if not row:
        raise ValueError("No hay una solicitud de la guía pendiente para esta cuenta.")
    candidates = [key for key in api.candidates() if ledger.fingerprint("thread", key) == row[0]]
    if len(candidates) != 1:
        raise ValueError("El hilo ya no es verificable. Conciliar antes de responder.")
    thread = candidates[0]
    request = api.read(thread, clock())
    if not request:
        raise ValueError("El hilo ha cambiado. No se ha reservado ningún envío.")
    evidence, subject, reference = request
    draft = stage(ledger, evidence, clock())
    message = EmailMessage(policy=SMTP)
    message["From"] = INVITE["to"]
    message["To"] = evidence["email"]
    message["Subject"] = subject
    message["In-Reply-To"] = reference
    message["References"] = reference
    message.set_content(draft["body"])
    payload = {"threadId": thread, "raw": base64.urlsafe_b64encode(message.as_bytes()).decode()}
    reserve(ledger, contact, evidence, clock())
    try:
        result = api.call("messages/send", payload=payload)
        if result.get("threadId") != thread or not result.get("id"):
            raise GmailError("Gmail no confirmó el hilo.")
        settle(ledger, contact, "sent", clock(), result["id"])
    except Exception:
        # Even if this write fails the committed reservation still prevents a duplicate.
        settle(ledger, contact, "unknown", clock())
        raise GmailError("Resultado incierto. Comprobar Enviados. No repetir.") from None
    return {"contact": contact, "state": "sent"}
