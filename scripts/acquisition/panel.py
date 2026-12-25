"""Produce a local snapshot for the existing GTM viewer. No network or personal text."""
from __future__ import annotations

import csv
import io
import json
from pathlib import Path

from .cycle import Check
from .replies import reply_body

CHANNELS = {item["id"]: item for item in json.loads(Path(__file__).with_name("channels.json").read_text())}
STATES = {
    "pendiente": {"en_revision", "descartado"},
    "en_revision": {"presentado", "publicado", "descartado"},
    "presentado": {"aceptado", "descartado"},
    "aceptado": {"publicado", "descartado"},
    "descartado": set(),
    "publicado": set(),
}
CLARIFY = ("Soy Ángel, creador de Matchply, una herramienta con plan gratuito y suscripción opcional. "
           "La actividad se puede completar en papel, sin registros ni cesión de contactos. "
           "Solo compartiría un recurso de mi producto si la organización lo permite.")


def channels(ledger):
    last = dict(ledger.db.execute("SELECT channel,state FROM channel_event ORDER BY id"))
    return [dict(item, state=last.get(key, "pendiente")) for key, item in CHANNELS.items()]


def advance(ledger, key, state, now):
    if key not in CHANNELS:
        raise ValueError("Canal desconocido.")
    with ledger.transaction():
        current = next(item for item in channels(ledger) if item["id"] == key)
        if state not in STATES[current["state"]]:
            raise ValueError("Transición no válida o actuación ya registrada. No repetir.")
        own = current["via"] == "linkedin"
        if (own and state == "presentado") or (not own and state == "publicado" and current["state"] != "aceptado"):
            raise ValueError("Comprueba el tipo de canal y el permiso del organizador.")
        ledger.db.execute("INSERT INTO channel_event(channel,state,at) VALUES(?,?,?)",
                          (key, state, now.isoformat()))
    return {"id": key, "state": state}


def destination(check: Check | None):
    if not check:
        return "Sin comprobar en esta ejecución. Usa el ciclo de captación para verificar los destinos."
    if not check.trial:
        return "Prueba no verificada. Se retiran los enlaces y borradores de respuesta hasta comprobar la web."
    if not check.comparison:
        return "Prueba directa verificada. El comparador aún no está disponible o no ha podido verificarse."
    return "Comparador y acceso a la prueba verificados."


def opportunities(ledger, check: Check | None = None):
    lines = ["# Distribución", "", "Borradores del 25 de diciembre de 2026. Revalidar la convocatoria, "
             "la capacidad de impartir la sesión y la URL antes de actuar. Una convocatoria abierta permite "
             "evaluar una propuesta, nunca extraer su lista de asistentes.", "", destination(check), ""]
    comparison = bool(check and check.trial and check.comparison)
    for item in channels(ledger):
        title = item["name"]
        if item.get("source"):
            title = f'[{title}]({item["source"]})'
        lines.extend([f'## {title} · {item["state"]}', "", f'Código `{item["id"]}`', ""])
        if item["state"] in {"publicado", "descartado"}:
            lines.extend(["Cerrado. No repetir.", ""])
            continue
        lines.extend([item["route"], "", f'**{item["title"]}**', "",
                      item["text"] if comparison else item.get("direct", item["text"]), ""])
        if item["via"] != "linkedin":
            lines.extend([CLARIFY, "", "Material opcional para asistentes con permiso de la organización", ""])
        if check and check.trial:
            path = "comparar-ofertas" if comparison else "try"
            lines.extend([f'https://matchply.com/{path}?via={item["via"]}', ""])
    return "\n".join(lines)


def registry(ledger, status):
    pending = {item["contact"]: item["state"] for item in status["queue"]}
    out = io.StringIO()
    out.write("\ufeff")
    writer = csv.writer(out, delimiter=";")
    writer.writerow(["ID", "Excluido", "Retenido", "Contacto previo", "Acceso registrado", "Primer contacto",
                     "Recordatorio", "Acceso histórico", "Petición de feedback", "Estado T3", "Último cambio T3",
                     "Motivo de exclusión T3"])
    rows = ledger.db.execute("""
        SELECT c.id, c.excluded, c.held, c.contacted, c.linked,
               max(CASE WHEN a.stage='contact' THEN a.day END),
               max(CASE WHEN a.stage='followup' THEN a.day END),
               max(CASE WHEN a.stage='access' THEN a.day END),
               max(CASE WHEN a.stage='feedback' THEN a.day END),
               r.state, r.updated, (SELECT h.event FROM history h WHERE h.contact=c.id
                 AND h.event IN ('unsubscribe','bounced','complaint','declined') ORDER BY id DESC LIMIT 1)
        FROM contact c LEFT JOIN activity a ON a.contact=c.id LEFT JOIN request r ON r.contact=c.id
        GROUP BY c.id ORDER BY c.id""")
    for row in rows:
        writer.writerow([*row[:9], pending.get(row[0], row[9]), *row[10:]])
    return out.getvalue()


def report(ledger, now, check: Check | None = None):
    with ledger.transaction():
        status = ledger.status(now)
        cap, snapshot = status["capacity"], status["snapshot"]
        drafts = status["totals"].get("draft", 0)
        items = channels(ledger)
        pending = [i["id"] for i in items if i["state"] == "pendiente"]
        current = [i["id"] for i in items if i["state"] in {"en_revision", "presentado", "aceptado"}]
        summary = (f'Por comprobar · {drafts} | Respuestas confirmadas hoy · {cap["sent"]} | '
                   f'Cupo máximo restante · {cap["remaining"]} | Acciones de difusión pendientes · {len(pending)}')
        if check:
            summary += " | " + destination(check)
        lines = [f'# Captación del {cap["day"]} · Madrid', "", summary, "",
                 "## Bandeja y enlaces", "",
                 check.inbox if check else destination(check), "",
                 "Esta ejecución no publica ni envía mensajes.", "",
                 "## Control de salida", "",
                 f'Límite compartido de {cap["limit"]} al día. El histórico incluye {cap["legacy"]} actuaciones '
                 f'con fecha de hoy. Hay {cap["reserved"]} reservas de T3 y {cap["bounced"]} rebotes registrados hoy.',
                 "", "Pausas activas · " + (", ".join(cap["pauses"]) or "ninguna"), "",
                 "El cupo disponible depende de lo conciliado. Antes de responder, verificar el buzón original, "
                 "Enviados, bajas y cualquier otro emisor. Los huecos sin petición se dejan vacíos.", "",
                 "## Solicitudes", ""]
        for item in status["queue"]:
            lines.extend([f'### {item["contact"]} · {item["state"]} · {item["mailbox"]}', "",
                          f'Recibida el {item["received"]}', ""])
            if item["state"] == "draft" and (not check or check.trial):
                lines.extend(["Borrador local sujeto a una nueva lectura del hilo", "",
                              reply_body(item["mailbox"], item["language"]), ""])
            elif item["state"] != "draft":
                lines.extend(["Conciliar sin enviar.", ""])
        if not status["queue"]:
            lines.extend(["Sin solicitudes pendientes.", ""])
        lines.extend(["## Distribución", "", "Revisar el archivo de oportunidades. "
                      "Registrar cada actuación por su código antes y después de usar el canal.", "",
                      "En curso · " + (", ".join(current) or "ninguna"), "",
                      "Próximas acciones · " + (", ".join(pending[:3]) or "investigar nuevas convocatorias"), "",
                      "## Procedencia", "", f'Última importación de {snapshot.get("rows", 0)} fichas. '
                      f'{snapshot.get("touched", 0)} con rastro de contacto y {snapshot.get("access", 0)} con entrega anotada. '
                      "El registro CSV refleja las exclusiones acumuladas. Conservar el Excel original por separado.", ""])
        return {"summary": summary, "panel": "\n".join(lines), "opportunities": opportunities(ledger, check),
                "registry": registry(ledger, status)}
