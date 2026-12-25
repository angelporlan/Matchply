"""Local acquisition controls. Read customer data from stdin only."""
import argparse
import datetime as dt
import json
import sqlite3
import sys
import xml.etree.ElementTree as ET
import zipfile
from contextlib import closing
from pathlib import Path

from .history import MADRID, read_snapshot
from .ledger import Ledger


def main():
    parser = argparse.ArgumentParser(description="Captación de Matchply en T3")
    commands = parser.add_subparsers(dest="action")
    commands.add_parser("estado", help="Ver el histórico, la cola y el cupo de Madrid")
    commands.add_parser("importar", help="Conciliar el Excel de Capter").add_argument("file", type=Path)
    args = parser.parse_args()
    now = dt.datetime.now(MADRID)
    with closing(Ledger()) as ledger:
        if args.action == "importar":
            ledger.import_history(read_snapshot(args.file))
        print(json.dumps(ledger.status(now), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, sqlite3.Error, zipfile.BadZipFile, ET.ParseError) as error:
        # Never echo third-party rows, paths or SQLite messages.
        print(str(error) if type(error) is ValueError else
              f"No se pudo completar la operación ({type(error).__name__}).", file=sys.stderr)
        sys.exit(1)
