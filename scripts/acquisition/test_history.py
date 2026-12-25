from __future__ import annotations

import datetime as dt
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from scripts.acquisition.history import MADRID, REQUIRED, address, date_cell, read_snapshot, thread_id
from scripts.acquisition.ledger import Ledger

NOW = dt.datetime(2026, 12, 25, 10, 0, tzinfo=MADRID)
HEADERS = sorted(REQUIRED, reverse=True)


def book(path, rows, mode="ACTIVO", limit="10.0", headers=None):
    """Tiny synthetic export with reordered columns, sheet paths and shared strings."""
    titles = headers or HEADERS

    def xml_row(number, values):
        cells = "".join(
            f'<c r="{chr(65+i)}{number}" t="inlineStr"><is><t>{escape(v)}</t></is></c>'
            for i, v in enumerate(values) if v)
        return f'<row r="{number}">{cells}</row>'

    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("xl/workbook.xml", """
            <workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
            <sheets><sheet name="Config" r:id="r1"/><sheet name="Hoja 1" r:id="r2"/></sheets></workbook>""")
        archive.writestr("xl/_rels/workbook.xml.rels", """
            <Relationships><Relationship Id="r1" Target="worksheets/s2.xml"/>
            <Relationship Id="r2" Target="/xl/worksheets/s1.xml"/></Relationships>""")
        archive.writestr("xl/sharedStrings.xml", "<sst><si><r><t>Lead</t></r><r><t> ID</t></r></si></sst>")
        config = [["modo_envio", mode], ["max_envios_dia", limit], ["max_rebotes_dia", "3"]]
        archive.writestr("xl/worksheets/s2.xml", "<worksheet><sheetData>" + "".join(
            xml_row(i + 1, pair) for i, pair in enumerate(config)) + "</sheetData></worksheet>")
        first = xml_row(6, titles).replace('t="inlineStr"><is><t>Lead ID</t></is>', 't="s"><v>0</v>')
        data = "".join(xml_row(i + 7, [row.get(k, "") for k in titles]) for i, row in enumerate(rows))
        archive.writestr("xl/worksheets/s1.xml", f"<worksheet><sheetData>{first}{data}</sheetData></worksheet>")
    return read_snapshot(path)


def row(n=1, **fields):
    return {"Lead ID": f"MP-{n:04}", "Email/usuario": f"candidate{n}@example.org",
            "Canal": "Email", "Estado": "Pendiente de respuesta", **fields}


class CapterTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.path = self.root / "sample.xlsx"
        self.store = Ledger(self.root)
        self.addCleanup(self.store.close)

    def test_import_never_creates_permission_or_reactivates(self):
        snapshot = book(self.path, [
            row(**{"No contactar": "Sí", "Fecha contacto": "2026-12-25 08:15 Madrid"}),
            row(2, **{"Estado": "2. Listo para enviar", "Thread ID/URL": "1234567890123456"}),
            row(3, **{"Estado": "2. Listo para enviar", "Error/bloqueo": "rechazado"}),
        ], limit="35")
        self.store.import_history(snapshot)
        self.store.import_history(snapshot)
        status = self.store.status(NOW)
        self.assertEqual(status["snapshot"]["touched"], 2)
        self.assertEqual(status["snapshot"]["ready_touched"], 1)
        self.assertEqual(status["snapshot"]["ready_held_unsent"], 1)
        self.assertEqual(status["capacity"]["remaining"], 9)
        self.assertEqual(status["queue"], [])
        self.store.import_history(book(self.path, [row(i) for i in range(1, 4)], mode="PAUSADO"))
        self.assertEqual(self.store.capacity(NOW)["remaining"], 0)
        self.assertEqual(self.store.db.execute("SELECT sum(excluded) FROM contact").fetchone()[0], 1)
        self.assertNotIn(b"candidate1@", (self.root / "capter.sqlite3").read_bytes())

    def test_aliases_and_dates(self):
        self.assertEqual(address("A.b+offer@Googlemail.com "), address("ab@gmail.com"))
        self.assertNotEqual(address("a.b@test.org"), address("ab@test.org"))
        self.assertIsNone(address("a@b.org\nCc:a@b.org"))
        self.assertEqual(thread_id("https://mail.google.com/mail/u/3/#search/hello/1234567890123456"),
                         thread_id("https://mail.google.com/mail/?authuser=1#all/1234567890123456"))
        self.assertEqual(thread_id("https://mail.google.com/mail/u/0/#sent/thread-f:1234567890123456789"),
                         format(1234567890123456789, "x"))
        self.assertIsNone(thread_id("https://example.org/mail/u/0/#sent/1234567890123456"))
        self.assertEqual(date_cell("46307.125"), "2026-10-12")
        self.assertEqual(date_cell("2026-10-12 08:12 (Europe/Madrid)"), "2026-10-12")

    def test_rejects_bad_sources_and_identity_replacement_atomically(self):
        self.assertIn("sin_historico", self.store.capacity(NOW)["pauses"])
        for bad in ([row(), row()], [row(**{"Fecha contacto": "?"})], [row(**{"Email/usuario": "abc"})], []):
            with self.assertRaises(ValueError):
                book(self.path, bad)
        with self.assertRaises(ValueError):
            book(self.path, [row()], headers=HEADERS[:-1])
        with self.assertRaises(ValueError):
            book(self.path, [row()], limit="0")
        self.store.import_history(book(self.path, [row(), row(2)]))
        with self.assertRaises(ValueError):
            self.store.import_history(book(self.path, [row()]))
        with self.assertRaises(ValueError):
            self.store.import_history(book(self.path, [row(**{"No contactar": "Sí"}), row(2, **{"Email/usuario": "x@y.org"})]))
        self.assertEqual(self.store.db.execute("SELECT sum(excluded) FROM contact").fetchone()[0], 0)
