"""A request authorizes one useful reply in the same conversation, never a sequence."""
from __future__ import annotations

import datetime as dt
import re
import unicodedata

from .history import address
from .ledger import Ledger, madrid_day

WINDOW = dt.timedelta(days=7)
FRESH = dt.timedelta(minutes=5)
MAILBOXES = ("founder", "support")
COPY = {
    "es": (
        "Aquí tienes el enlace que pediste para probar Matchply.\n"
        "https://matchply.com/try?via=capter\n\n"
        "Elige una oferta que te interese esta semana. Pega tu CV y el texto de la oferta, "
        "pulsa «Ver mi encaje» y comprueba qué requisito puedes demostrar con un ejemplo. "
        "Puedes adaptar el CV, revisar los cambios y descargar un PDF gratis sin crear cuenta.\n\n"
        "Si tienes otra oferta, guarda la primera versión y reutiliza el original. "
        "Pro te sirve si quieres comparar varias ofertas en lote y conservar más versiones.\n\n"
        "Ángel · Matchply\nSolo respondo a esta solicitud. Puedes decirme «baja» en este hilo."
    ),
    "en": (
        "Here’s the Matchply link you asked for.\nhttps://matchply.com/try?via=capter\n\n"
        "Pick a job you'd apply for this week. Paste your resume and the job description. "
        "Check which requirements you can back up with an example, review the edits and "
        "download one PDF for free without an account.\n\n"
        "For a second application, save the first version and reuse your original. "
        "Pro lets you compare jobs in batches and keep more versions.\n\n"
        "Ángel · Matchply\nThis is a one-off reply. You can opt out by replying “stop”."
    ),
}
GUIDE = {
    "es": (
        "Tu guía para elegir entre dos ofertas\n\n"
        "1. Separa en cada oferta los requisitos imprescindibles de los que solo suman puntos.\n"
        "2. Escribe una prueba por requisito. Por ejemplo, «automaticé el informe de ventas con SQL». "
        "Si no tienes un ejemplo, deja ese punto pendiente.\n"
        "3. Comprueba los requisitos que descartan una opción, como horario o ubicación. "
        "Empieza por la oferta en la que puedas demostrar mejor lo imprescindible.\n\n"
        "Aquí tienes el enlace que pediste. Pega tu CV y esa oferta para revisar los cambios y descargar "
        "un PDF sin cuenta ni tarjeta.\nhttps://matchply.com/try?via=capter\n\n"
        "Para la segunda, guarda tu versión y usa «Adaptar a otra oferta» con el original.\n\n"
        "Ángel · Matchply\nEste es el único correo de la guía. Puedes responder «baja» en este hilo."
    ),
    "en": (
        "Your guide to choosing between two jobs\n\n"
        "1. Separate each job’s requirements from its nice-to-haves.\n"
        "2. Write down one example per requirement, such as “I automated the sales report with SQL.” "
        "Leave gaps blank.\n"
        "3. Check deal breakers such as location or working hours. Start with the role for which "
        "you can show the strongest evidence of the essentials.\n\n"
        "Here’s the link you requested. Paste your resume and that job, review the edits and download "
        "one PDF without an account or a card.\nhttps://matchply.com/try?via=capter\n\n"
        "Save that version and reuse your original resume for the second job.\n\n"
        "Ángel · Matchply\nThis guide is a one-off email. Reply “stop” to opt out."
    ),
}


def reply_body(mailbox, language):
    return (GUIDE if mailbox == "support" else COPY)[language]


def timestamp(value):
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError("Fecha inválida.")
    try:
        result = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        if result.tzinfo is None:
            raise ValueError()
        return result.astimezone(dt.timezone.utc)
    except ValueError:
        raise ValueError("Fecha ISO con zona horaria requerida.") from None


def request_language(quote):
    """Conservative second check after reading the latest inbound in Gmail."""
    text = "".join(c for c in unicodedata.normalize("NFD", quote.casefold()) if not unicodedata.combining(c))
    if len(text) > 500 or re.search(
            r"\b(no|nunca|ni|tampoco|tengo el enlace|baja|quitar|borra\w*|elimina\w*|stop|spam|"
            r"unsubscribe|don't|don’t|not|never|already|reported|remove|cancel\w*|deja\w*|rechazo)\b"
            r"|@|https?:|[<>]|\bwrote\b|\bescribio\b", text):
        return None
    if re.search(r"\b(?:pasame|mandame|enviame|comparteme|me (?:pasas|mandas|envias|compartes)|"
                 r"quiero recibir|puedes (?:pasarme|mandarme|enviarme|compartirme)) "
                 r"(?:el |un |tu )?(?:enlace|link)\b", text):
        return "es"
    if re.search(r"\b(?:send|share|give) (?:me )?(?:the |a |your )?link\b", text):
        return "en"
    return None


def inspect(ledger: Ledger, data, now):
    if not isinstance(data, dict) or set(data) != {
        "email", "thread", "mailbox", "received", "checked", "inbound", "last", "already_sent"
    } or not all(isinstance(v, str) for k, v in data.items() if k != "already_sent"):
        raise ValueError("Se necesita una lectura completa del hilo.")
    if data["last"] != "requester" or data["already_sent"] is not False or data["mailbox"] not in MAILBOXES:
        raise ValueError("Hilo no apto. Comprueba remitente, respuestas y Enviados.")
    received, checked = timestamp(data["received"]), timestamp(data["checked"])
    if received > checked or not dt.timedelta(0) <= now - checked <= FRESH or now - received > WINDOW:
        raise ValueError("Lectura o petición caducada. No acumular seguimientos.")
    language = request_language(data["inbound"])
    if not language:
        raise ValueError("La petición de enlace debe ser inequívoca. Revisar fuera de la cola.")
    email, thread = ledger.identities(data["email"], data["thread"])
    proof = ledger.fingerprint("inbound", "\0".join((email, thread, data["mailbox"], received.isoformat(),
                                                      data["inbound"].strip())))
    return email, thread, proof, received, language


def match(ledger, email, thread):
    rows = ledger.db.execute("SELECT * FROM contact WHERE email_key=? OR thread_key=?", (email, thread)).fetchall()
    if not rows:
        return None
    if len(rows) != 1 or rows[0]["email_key"] != email or rows[0]["thread_key"] != thread:
        raise ValueError("Identidad histórica, hilo distinto o coincidencia ambigua. No duplicar.")
    row = rows[0]
    if row["held"] or row["excluded"] or row["linked"]:
        raise ValueError("Exclusión, incidencia o enlace ya registrado.")
    return row["id"]


def stage(ledger, data, now):
    email, thread, proof, received, language = inspect(ledger, data, now)
    with ledger.transaction():
        if not ledger.get("snapshot"):
            raise ValueError("Carga antes el histórico de exclusiones.")
        contact = match(ledger, email, thread)
        if not contact:
            contact = "T3-" + email[:12]
            ledger.db.execute("INSERT INTO contact VALUES(?,?,?,0,0,0,0)", (contact, email, thread))
        previous = ledger.db.execute("SELECT state,proof FROM request WHERE contact=?", (contact,)).fetchone()
        if previous:
            if previous["state"] != "draft" or previous["proof"] != proof:
                raise ValueError("Ya existe una actuación o petición diferente. Conciliar el hilo.")
        else:
            ledger.db.execute("INSERT INTO request VALUES(?,?,?,?,?,'draft',?,NULL)",
                              (contact, proof, received.isoformat(), data["mailbox"], language, now.isoformat()))
            ledger.record(contact, "draft", now)
    return {"contact": contact, "state": "draft", "body": reply_body(data["mailbox"], language)}


def reserve(ledger, contact, data, now):
    """Commit first. Only the winning caller may act in Gmail. No automatic retries."""
    email, thread, proof, _, language = inspect(ledger, data, now)
    with ledger.transaction():
        if not ledger.capacity(now)["remaining"]:
            raise ValueError("Envíos detenidos o cupo completo.")
        if match(ledger, email, thread) != contact:
            raise ValueError("El hilo y la dirección no corresponden a la solicitud.")
        result = ledger.db.execute("""UPDATE request SET state='reserved', updated=?
            WHERE contact=? AND proof=? AND state='draft'""", (now.isoformat(), contact, proof))
        if result.rowcount != 1:
            raise ValueError("Petición distinta, retenida o ya tramitada. No repetir.")
        ledger.record(contact, "reserved", now)
    return {"contact": contact, "state": "reserved", "body": reply_body(data["mailbox"], language)}


def settle(ledger, contact, outcome, now, receipt=None):
    if outcome not in ("sent", "unknown", "closed", "external"):
        raise ValueError("Resultado no válido.")
    if outcome in ("sent", "external") and not (
            isinstance(receipt, str) and re.fullmatch(r"[a-zA-Z0-9._+@<>-]{10,250}", receipt)):
        raise ValueError("Falta el identificador de mensaje confirmado por Gmail.")
    key = ledger.fingerprint("receipt", receipt) if outcome in ("sent", "external") else None
    with ledger.transaction():
        row = ledger.db.execute("SELECT * FROM request WHERE contact=?", (contact,)).fetchone()
        allowed = {"reserved", "unknown"}
        if outcome in ("external", "closed"):
            allowed.add("draft")
        if not row or row["state"] not in allowed:
            raise ValueError("Estado incompatible. No volver a enviar.")
        ledger.db.execute("UPDATE request SET state=?, updated=?, receipt=? WHERE contact=?",
                          (outcome, now.isoformat(), key, contact))
        if key:
            ledger.db.execute("UPDATE contact SET linked=1,contacted=1 WHERE id=?", (contact,))
            if outcome == "external" or madrid_day(timestamp(row["updated"])) != madrid_day(now):
                ledger.db.execute("INSERT OR IGNORE INTO activity VALUES(?, 'access', ?)", (contact, madrid_day(now)))
        ledger.record(contact, outcome, now)


def suppress(ledger, email, reason, now):
    if reason not in ("unsubscribe", "bounced", "complaint", "declined"):
        raise ValueError("Motivo de exclusión no válido.")
    key = ledger.fingerprint("email", address(email))
    if not key:
        raise ValueError("Dirección no válida.")
    with ledger.transaction():
        contacts = [r[0] for r in ledger.db.execute("SELECT id FROM contact WHERE email_key=?", (key,))]
        if not contacts:
            contacts = ["T3-" + key[:12]]
            ledger.db.execute("INSERT INTO contact VALUES(?,?,NULL,1,1,0,0)", (contacts[0], key))
        for contact in contacts:
            ledger.db.execute("UPDATE contact SET held=1,excluded=1 WHERE id=?", (contact,))
            ledger.db.execute("""UPDATE request SET state='blocked',updated=?
                WHERE contact=? AND state='draft'""", (now.isoformat(), contact))
        prior = ledger.db.execute("SELECT 1 FROM history WHERE contact=? AND event=?", (contacts[0], reason)).fetchone()
        if not prior:
            ledger.record(contacts[0], reason, now)
        if reason == "complaint":
            ledger.put("pause", "queja")
