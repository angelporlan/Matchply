"""Local acquisition controls. Read customer data from stdin only."""
import argparse
import datetime as dt
import json
import os
import sqlite3
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from contextlib import closing
from pathlib import Path

from .history import MADRID, read_snapshot
from .cycle import run_cycle
from .gmail import Gmail, GmailError, inbox_url, review, send_one
from .ledger import Ledger
from .panel import CHANNELS, STATES, advance, channels, report
from .replies import reserve, settle, stage, suppress


def input_data():
    if sys.stdin.isatty():
        raise ValueError("Pasa la evidencia por entrada estándar.")
    raw = sys.stdin.read(4097)
    if len(raw) > 4096:
        raise ValueError("Entrada demasiado larga.")
    return json.loads(raw)


def main():
    parser = argparse.ArgumentParser(description="Captación de Matchply en T3")
    commands = parser.add_subparsers(dest="action")
    commands.add_parser("estado", help="Ver el histórico, la cola y el cupo de Madrid")
    commands.add_parser("informe", help="Preparar archivos para el visor de captación")
    commands.add_parser("ciclo", help="Verificar enlaces públicos, revisar la bandeja si hay API y preparar el panel")
    commands.add_parser("canales", help="Consultar oportunidades de distribución")
    channel = commands.add_parser("canal", help="Registrar un cambio en una propuesta o publicación")
    channel.add_argument("id", choices=CHANNELS)
    channel.add_argument("state", choices=STATES)
    commands.add_parser("importar", help="Conciliar el Excel de Capter").add_argument("file", type=Path)
    commands.add_parser("borrador", help="Preparar una petición recibida en Gmail (JSON por stdin)")
    commands.add_parser("reservar", help="Verificar el hilo de nuevo y descontar un hueco").add_argument("contact")
    result = commands.add_parser("resultado", help="Conciliar Gmail sin repetir la operación")
    result.add_argument("contact")
    result.add_argument("outcome", choices=("sent", "unknown", "closed", "external"))
    commands.add_parser("excluir", help="Registrar baja, rechazo, queja o rebote (JSON por stdin)")
    commands.add_parser("pausar", help="Detener las reservas")
    inbox = commands.add_parser("bandeja", help="Revisar las peticiones de guía en Gmail, sin enviar")
    inbox.add_argument("--abrir-si-falta-api", action="store_true", help="Abrir la búsqueda en Chrome en macOS")
    send = commands.add_parser("responder", help="Responder una petición de guía por su ID en Gmail")
    send.add_argument("contact")
    send.add_argument("--autorizar-envio", action="store_true", required=True)
    commands.add_parser("reanudar", help="Retirar la pausa local tras revisar la causa")
    args = parser.parse_args()
    now = dt.datetime.now(MADRID)
    with closing(Ledger()) as ledger:
        answer = None
        if args.action == "importar":
            ledger.import_history(read_snapshot(args.file))
        elif args.action == "informe":
            answer = report(ledger, now)
        elif args.action == "ciclo":
            check = run_cycle(ledger)
            answer = report(ledger, dt.datetime.now(MADRID), check)
        elif args.action == "canales":
            answer = channels(ledger)
        elif args.action == "canal":
            answer = advance(ledger, args.id, args.state, now)
        elif args.action == "borrador":
            answer = stage(ledger, input_data(), now)
        elif args.action == "bandeja":
            if args.abrir_si_falta_api and not os.getenv("MATCHPLY_GMAIL_TOKEN", "").strip():
                if sys.platform == "darwin":
                    subprocess.run(["open", "-a", "Google Chrome", inbox_url()], check=True)
                answer = {"revision_manual": inbox_url(), "envios": 0}
            else:
                answer = review(ledger, Gmail())
        elif args.action == "responder":
            answer = send_one(ledger, Gmail(), args.contact)
        elif args.action == "reservar":
            answer = reserve(ledger, args.contact, input_data(), now)
        elif args.action == "resultado":
            receipt = input_data()["receipt"] if args.outcome in ("sent", "external") else None
            settle(ledger, args.contact, args.outcome, now, receipt)
        elif args.action == "excluir":
            data = input_data()
            suppress(ledger, data["email"], data["reason"], now)
        elif args.action in ("pausar", "reanudar"):
            with ledger.transaction():
                ledger.put("pause", (ledger.get("pause") or "manual") if args.action == "pausar" else "")
        print(json.dumps(answer or ledger.status(now), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except GmailError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except (ValueError, KeyError, TypeError, AttributeError, OSError, sqlite3.Error,
            subprocess.CalledProcessError, zipfile.BadZipFile, ET.ParseError) as error:
        # Never echo third-party rows, paths or SQLite messages.
        print(str(error) if type(error) is ValueError else
              f"No se pudo completar la operación ({type(error).__name__}).", file=sys.stderr)
        sys.exit(1)
