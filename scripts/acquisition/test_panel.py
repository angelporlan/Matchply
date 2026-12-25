import csv
import datetime as dt
import io
import tempfile
import unittest
from pathlib import Path

from scripts.acquisition.ledger import Ledger
from scripts.acquisition.panel import CHANNELS, advance, channels, report
from scripts.acquisition.replies import stage, suppress
from scripts.acquisition.test_history import NOW, book, row
from scripts.acquisition.test_replies import evidence


class PanelTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.store = Ledger(root)
        self.addCleanup(self.store.close)
        self.store.import_history(book(root / "test.xlsx", [
            row(**{"Fecha contacto": "2026-10-12", "Thread ID/URL": "conversation1"}),
            row(2, **{"No contactar": "Sí"}),
        ]))

    def test_csv_and_drafts_do_not_expose_input_or_allow_formula_injection(self):
        data = evidence(inbound="=AB123 Pásame el enlace")
        stage(self.store, data, NOW)
        suppress(self.store, "abc@gmail.com", "declined", NOW)
        result = report(self.store, NOW)
        for field in [data["inbound"], data["email"], data["thread"], "abc@gmail.com", self.store.get("key")]:
            self.assertNotIn(field, str(result))
        self.assertIn("matchply.com/try", result["panel"])
        records = list(csv.reader(io.StringIO(result["registry"]), delimiter=";"))
        self.assertEqual(len(records), 4)
        self.assertEqual(records[1][5], "2026-10-12")
        self.assertEqual(records[1][9], "draft")
        self.assertEqual(records[2][1], "1")
        self.assertEqual(records[3][-1], "declined")
        self.assertFalse(any(c.startswith(("=", "+", "-", "@")) for line in records for c in line))
        self.assertEqual(self.store.capacity(NOW)["remaining"], 10)

    def test_expired_is_never_a_ready_draft(self):
        stage(self.store, evidence(), NOW)
        later = NOW + dt.timedelta(days=7)
        self.assertIn("expired", report(self.store, later)["panel"])
        self.assertNotIn("matchply.com/try", report(self.store, later)["panel"])
        self.assertEqual(self.store.status(later)["totals"]["draft"], 0)

    def test_one_proposal_per_partner_and_one_publication_per_post(self):
        self.assertTrue(all(c["state"] == "pendiente" for c in channels(self.store)))
        for key, channel in CHANNELS.items():
            advance(self.store, key, "en_revision", NOW)
            with self.assertRaises(ValueError):
                advance(self.store, key, "en_revision", NOW)
            if channel["via"] != "linkedin":
                with self.assertRaises(ValueError):
                    advance(self.store, key, "publicado", NOW)
                advance(self.store, key, "presentado", NOW)
                advance(self.store, key, "aceptado", NOW)
            advance(self.store, key, "publicado", NOW)
            with self.assertRaises(ValueError):
                advance(self.store, key, "presentado", NOW)
        self.assertNotIn("matchply.com/", report(self.store, NOW)["opportunities"])
