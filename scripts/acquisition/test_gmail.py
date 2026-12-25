from __future__ import annotations

import base64
import datetime as dt
import tempfile
import unittest
from email import message_from_bytes, policy
from pathlib import Path
from unittest.mock import patch

from scripts.acquisition.gmail import Gmail, GmailError, INVITE, review, send_one, inbox_search, inbox_url
from scripts.acquisition.ledger import Ledger
from scripts.acquisition.replies import suppress
from scripts.acquisition.test_history import book, row, NOW


class Inbox(Gmail):
    def __init__(self, language="es"):
        source = INVITE[language]
        self.thread = "abcdef1234567890"
        self.address = "entrant@example.org"
        self.posts = []
        self.failure = None
        self.extra_match = False
        self.profile = INVITE["to"]
        self.headers = [
            {"name": "Subject", "value": source["subject"]}, {"name": "From", "value": self.address},
            {"name": "To", "value": self.profile}, {"name": "Message-ID", "value": "<in-001@example.org>"},
        ]
        self.original = {
            "id": self.thread, "threadId": self.thread, "labelIds": ["INBOX"],
            "internalDate": str(int((NOW - dt.timedelta(minutes=12)).timestamp() * 1000)),
            "payload": {"mimeType": "text/plain", "headers": self.headers,
                        "body": {"data": base64.urlsafe_b64encode(source["body"].encode()).decode().rstrip("=")}},
        }
        self.messages = [self.original]

    def call(self, endpoint, query=None, payload=None):
        if endpoint == "profile":
            return {"emailAddress": self.profile}
        if endpoint == "threads":
            return {"threads": [{"id": self.thread}]}
        if endpoint == "threads/" + self.thread:
            return {"id": self.thread, "messages": self.messages}
        if endpoint == "messages":
            return {"messages": [{"id": self.thread}] * (2 if self.extra_match else 1)}
        if endpoint == "messages/send":
            self.posts.append(payload)
            if self.failure:
                raise self.failure
            return {"id": "message-confirmed", "threadId": self.thread}
        raise AssertionError(endpoint)


class GmailTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.store = Ledger(root)
        self.addCleanup(self.store.close)
        self.store.import_history(book(root / "test.xlsx", [row()]))
        self.inbox = Inbox()

    def intake(self):
        return review(self.store, self.inbox, lambda: NOW)["drafts"]

    def send(self, contact):
        return send_one(self.store, self.inbox, contact, lambda: NOW)

    def test_exact_published_opt_in_only_goes_to_original_sender_in_same_thread(self):
        contact, = self.intake()
        self.assertEqual(self.inbox.posts, [])
        self.assertEqual(self.send(contact)["state"], "sent")
        payload, = self.inbox.posts
        self.assertEqual(payload["threadId"], self.inbox.thread)
        mail = message_from_bytes(base64.urlsafe_b64decode(payload["raw"]), policy=policy.default)
        self.assertEqual(mail["To"], self.inbox.address)
        self.assertEqual(mail["From"], INVITE["to"])
        self.assertEqual(mail["Subject"], INVITE["es"]["subject"])
        self.assertEqual(mail["In-Reply-To"], "<in-001@example.org>")
        self.assertIn("ofertas", mail.get_content())
        self.assertNotIn(contact, mail.get_content())
        with self.assertRaises(ValueError):
            self.send(contact)
        self.assertEqual(len(self.inbox.posts), 1)

    def test_modified_thread_or_suppression_prevents_send(self):
        contact, = self.intake()
        self.inbox.messages.append(self.inbox.original)
        with self.assertRaises(ValueError):
            self.send(contact)
        self.inbox.messages.pop()
        self.inbox.extra_match = True
        with self.assertRaises(ValueError):
            self.send(contact)
        self.inbox.extra_match = False
        suppress(self.store, self.inbox.address, "unsubscribe", NOW)
        with self.assertRaises(ValueError):
            self.send(contact)
        self.assertEqual(self.inbox.posts, [])
        self.assertEqual(self.store.capacity(NOW)["reserved"], 0)

    def test_failure_after_submission_freezes_contact(self):
        self.inbox = Inbox("en")
        contact, = self.intake()
        self.inbox.failure = TimeoutError()
        with self.assertRaises(GmailError):
            self.send(contact)
        self.assertEqual(self.intake(), [])
        with self.assertRaises(ValueError):
            self.send(contact)
        self.assertEqual(len(self.inbox.posts), 1)
        self.assertEqual(self.store.status(NOW)["totals"], {"unknown": 1})
        self.assertEqual(self.store.capacity(NOW)["remaining"], 9)

    def test_no_outgoing_calls_for_missing_or_wrong_identity_or_ambiguous_request(self):
        with patch.dict("os.environ", {}, clear=True), self.assertRaises(GmailError):
            Gmail()
        self.inbox.profile = "wrong@example.org"
        with self.assertRaises(GmailError):
            self.intake()
        self.inbox.profile = INVITE["to"]
        for key in ["Reply-To", "Bcc", "From", "References", "List-Id", "Auto-Submitted"]:
            self.inbox.headers.append({"name": key, "value": "unexpected@example.org"})
            self.assertFalse(self.intake())
            self.inbox.headers.pop()
        for header in self.inbox.headers[1:3]:
            value = header["value"]
            header["value"] = value + ", other@example.org"
            self.assertFalse(self.intake())
            header["value"] = value
        self.inbox.original["payload"]["body"]["data"] = base64.urlsafe_b64encode(b"Pasame el link. Baja").decode()
        self.assertEqual(self.intake(), [])
        self.assertEqual(self.inbox.posts, [])

    def test_browser_opens_only_the_guide_search(self):
        from urllib.parse import unquote
        url = unquote(inbox_url())
        self.assertEqual(url, "https://mail.google.com/mail/?authuser=" + INVITE["to"] + "#search/" + inbox_search())
        self.assertNotIn(self.inbox.address, url)
        for lang in ("es", "en"):
            self.assertIn(INVITE[lang]["subject"], url)
