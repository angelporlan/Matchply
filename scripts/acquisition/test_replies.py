from __future__ import annotations

import datetime as dt
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier

from scripts.acquisition.ledger import Ledger
from scripts.acquisition.replies import reserve, settle, stage, suppress
from scripts.acquisition.test_history import book, row, NOW


def evidence(n=1, **fields):
    return {"email": f"candidate{n}@example.org", "thread": f"conversation{n}",
            "inbound": "¡Sí, pásame el enlace y lo pruebo!", "received": (NOW - dt.timedelta(hours=1)).isoformat(),
            "checked": NOW.isoformat(), "mailbox": "support", "last": "requester", "already_sent": False, **fields}


class RepliesTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.book = self.root / "sample.xlsx"
        self.store = Ledger(self.root)
        self.addCleanup(self.store.close)
        self.store.import_history(book(self.book, [
            row(**{"Thread ID/URL": "conversation1", "Fecha contacto": "2026-10-12"}),
            row(2, **{"No contactar": "Sí", "Thread ID/URL": "conversation2"}),
            row(3, **{"Fecha entrega acceso": "2026-11-02", "Thread ID/URL": "conversation3"}),
            row(4, **{"Estado": "No interesado", "Thread ID/URL": "conversation4"}),
            row(5, **{"Estado": "2. Listo para enviar", "Error/bloqueo": "Revisión"}),
        ]))

    def test_existing_request_once_and_never_repeat_unknown(self):
        draft = stage(self.store, evidence(), NOW)
        self.assertEqual(draft["contact"], "MP-0001")
        self.assertEqual(stage(self.store, evidence(), NOW), draft)
        self.assertEqual(self.store.capacity(NOW)["remaining"], 10)
        self.assertIn("https://matchply.com/try?via=capter", draft["body"])
        reserve(self.store, draft["contact"], evidence(), NOW)
        for state in ("reserved", "unknown"):
            self.assertEqual(self.store.status(NOW)["totals"], {state: 1})
            with self.assertRaises(ValueError):
                reserve(self.store, draft["contact"], evidence(), NOW)
            if state == "reserved":
                settle(self.store, draft["contact"], "unknown", NOW)
        with self.assertRaises(ValueError):
            settle(self.store, draft["contact"], "sent", NOW)
        settle(self.store, draft["contact"], "sent", NOW, "confirmed-id-1")
        self.assertEqual(self.store.capacity(NOW)["remaining"], 9)
        self.assertEqual(self.store.status(NOW)["queue"], [])
        with self.assertRaises(ValueError):
            stage(self.store, evidence(), NOW)
        raw = (self.root / "capter.sqlite3").read_bytes()
        for value in ("candidate1@", "conversation1", "confirmed-id-1", evidence()["inbound"]):
            self.assertNotIn(value.encode(), raw)

    def test_eligibility(self):
        for data in [evidence(i) for i in range(2, 6)] + [
            evidence(6, inbound="Interesante, gracias"), evidence(6, inbound="No me mandes nada. Pásame el link"),
            evidence(6, inbound="Baja"), evidence(6, last="founder"), evidence(6, already_sent=True),
            evidence(6, received="2026-09-10T00:00:00Z"), evidence(6, checked="2026-12-25T09:52:00+01:00"),
            evidence(6, received="2026-12-26T00:00:00Z"), evidence(6, received="2026-12-25"),
            evidence(6, thread="conversation1"), evidence(1, thread="conversation6"),
            evidence(6, inbound="On Friday someone wrote: send me the link"),
        ]:
            with self.assertRaises(ValueError):
                stage(self.store, data, NOW)
        self.assertEqual(self.store.status(NOW)["queue"], [])

    def test_unsubscribe_after_draft_and_complaint_pause(self):
        data = evidence(6, email="Ab.C+D@googlemail.com")
        draft = stage(self.store, data, NOW)
        suppress(self.store, "abc@gmail.com", "unsubscribe", NOW)
        with self.assertRaises(ValueError):
            reserve(self.store, draft["contact"], data, NOW)
        self.assertEqual(self.store.status(NOW)["queue"], [])
        suppress(self.store, "other@example.org", "complaint", NOW)
        self.assertIn("queja", self.store.capacity(NOW)["pauses"])
        self.assertEqual(self.store.capacity(NOW)["remaining"], 0)

    def test_refresh_and_conflict_with_external_sender(self):
        contact = stage(self.store, evidence(), NOW)["contact"]
        with self.assertRaises(ValueError):
            reserve(self.store, contact, evidence(inbound="Mándame el enlace"), NOW)
        with self.assertRaises(ValueError):
            reserve(self.store, contact, evidence(), NOW + dt.timedelta(minutes=6))
        settle(self.store, contact, "external", NOW, "gmail-message-id")
        self.assertEqual(self.store.capacity(NOW)["remaining"], 9)
        with self.assertRaises(ValueError):
            reserve(self.store, contact, evidence(), NOW)

    def test_madrid_day_bounces_and_aliases(self):
        for n in range(3):
            suppress(self.store, f"abc{n}@gmail.com", "bounced", NOW)
            suppress(self.store, f"a.bc{n}@gmail.com", "bounced", NOW)
        self.assertEqual(self.store.capacity(NOW)["bounced"], 3)
        self.assertEqual(self.store.capacity(NOW)["remaining"], 0)
        self.assertEqual(self.store.capacity(dt.datetime(2026, 12, 25, 23, tzinfo=dt.timezone.utc))["remaining"], 10)

    def test_concurrent_last_slot_across_two_mailboxes(self):
        def create(n):
            data = evidence(n, mailbox="support" if n % 2 else "founder")
            return stage(self.store, data, NOW)["contact"], data
        for n in range(10, 19):
            contact, data = create(n)
            reserve(self.store, contact, data, NOW)
        barrier = Barrier(2)
        def attempt(pair):
            contact, data = pair
            with closing(Ledger(self.root)) as other:
                barrier.wait(timeout=5)
                try:
                    reserve(other, contact, data, NOW)
                    return 1
                except ValueError:
                    return 0
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(attempt, [create(19), create(20)])), 1)
        self.assertEqual(self.store.capacity(NOW)["remaining"], 0)
        self.assertEqual(self.store.capacity(NOW)["reserved"], 10)
