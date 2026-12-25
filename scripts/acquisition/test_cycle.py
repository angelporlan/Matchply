import os
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from scripts.acquisition.cycle import COMPARISON, TRIAL, Check, check_links, run_cycle
from scripts.acquisition.ledger import Ledger
from scripts.acquisition.panel import CHANNELS, report
from scripts.acquisition.replies import stage
from scripts.acquisition.test_gmail import Inbox
from scripts.acquisition.test_history import book, row, NOW
from scripts.acquisition.test_replies import evidence

TRIAL_PAGE = '<meta http-equiv="refresh" content="1;url=/api/guest?redirect=/try&amp;via=linkedin">'
COMPARISON_PAGE = '<textarea id="job-a"></textarea><textarea id="job-b"></textarea><input id="job-terms">'


class CycleTest(unittest.TestCase):
    def test_only_checks_two_public_routes_and_never_follows_the_guest_redirect(self):
        paths = []

        def page(path):
            paths.append(path)
            return 200, "", TRIAL_PAGE if path == TRIAL else COMPARISON_PAGE

        self.assertEqual(check_links(page), (True, True))
        self.assertEqual(paths, [TRIAL, COMPARISON])
        self.assertEqual(check_links(lambda _: (200, "", TRIAL_PAGE)), (True, False))
        self.assertEqual(check_links(lambda _: (307, "/api/guest?redirect=/try&via=linkedin", "")), (True, False))
        self.assertEqual(check_links(lambda _: (307, "https://other.invalid/api/guest?via=linkedin", "")), (False, False))
        self.assertEqual(check_links(lambda _: (200, "", "error")), (False, False))
        self.assertEqual(check_links(lambda _: (503, "", TRIAL_PAGE)), (False, False))

    def test_trial_requires_a_single_attributed_redirect_to_the_trial(self):
        for bad in ("/api/guest?via=linkedin", "/api/guest?redirect=/login&via=linkedin",
                    "/api/guest?redirect=/try&via=linkedin&via=other", "//other.invalid/api/guest?redirect=/try&via=linkedin"):
            self.assertEqual(check_links(lambda _: (307, bad, "")), (False, False))
        for bad in (TRIAL_PAGE * 2, "<script>" + TRIAL_PAGE + "</script>",
                    TRIAL_PAGE.replace("/api/guest", "https://other.invalid/api/guest")):
            self.assertEqual(check_links(lambda _: (200, "", bad)), (False, False))
        self.assertEqual(check_links(lambda _: (307, "https://matchply.com/api/guest?via=linkedin&redirect=%2Ftry", "")),
                         (True, False))

    def test_distribution_never_advertises_an_unavailable_tool(self):
        with tempfile.TemporaryDirectory() as home, closing(Ledger(Path(home))) as store:
            store.import_history(book(Path(home) / "one.xlsx", [row()]))
            stage(store, evidence(7), NOW)
            direct = report(store, NOW, Check(True, False, ""))
            self.assertNotIn("/comparar-ofertas", direct["opportunities"])
            self.assertIn("/try?via=linkedin", direct["opportunities"])
            self.assertTrue(all(c.get("direct") for c in CHANNELS.values() if c["via"] == "linkedin"))
            online = report(store, NOW, Check(True, True, ""))
            self.assertIn("/comparar-ofertas?via=workshop", online["opportunities"])
            self.assertNotIn("/try?", online["opportunities"])
            offline = report(store, NOW, Check(False, False, ""))
            self.assertNotIn("https://matchply.com/", offline["opportunities"] + offline["panel"])
            self.assertEqual(store.capacity(NOW)["remaining"], 10)

    def test_read_only_and_missing_token_degrade_to_manual_review_without_addresses(self):
        with tempfile.TemporaryDirectory() as home, closing(Ledger(Path(home))) as store:
            store.import_history(book(Path(home) / "one.xlsx", [row()]))
            inbox = Inbox()
            def page(_):
                return 200, "", TRIAL_PAGE

            with patch.dict(os.environ, {"MATCHPLY_GMAIL_TOKEN": ""}):
                manual = run_cycle(store, page, lambda: self.fail("unexpected Gmail call"))
                self.assertIn("mail.google.com", manual.inbox)
            with patch.dict(os.environ, {"MATCHPLY_GMAIL_TOKEN": "sample-token"}), \
                    patch("scripts.acquisition.cycle.review") as read:
                from scripts.acquisition.gmail import review
                read.side_effect = lambda ledger, api: review(ledger, api, lambda: NOW)
                result = run_cycle(store, page, lambda: inbox)
                self.assertEqual(store.status(NOW)["totals"], {"draft": 1})
                self.assertIn("Borradores verificados 1", result.inbox)
                inbox.profile = "wrong@example.org"
                failed = run_cycle(store, page, lambda: inbox)
                self.assertIn("incompleta", failed.inbox)
                self.assertNotIn("sample-token", str(failed))
                self.assertNotIn(inbox.address, str(result))
                self.assertEqual(inbox.posts, [])
                self.assertEqual(store.capacity(NOW)["remaining"], 10)
