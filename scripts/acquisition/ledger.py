"""Private, local record shared by all T3 runs on the same Mac."""
from __future__ import annotations

import datetime as dt
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .history import MADRID, Snapshot, address, thread_id

HOME = Path.home() / ".local/share/matchply-acquisition"
WINDOW = dt.timedelta(days=7)
SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS contact(
    id TEXT PRIMARY KEY, email_key TEXT, thread_key TEXT, held INTEGER NOT NULL,
    excluded INTEGER NOT NULL, contacted INTEGER NOT NULL, linked INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS contact_email ON contact(email_key);
CREATE INDEX IF NOT EXISTS contact_thread ON contact(thread_key);
CREATE TABLE IF NOT EXISTS activity(
    contact TEXT NOT NULL REFERENCES contact(id), stage TEXT NOT NULL, day TEXT NOT NULL,
    PRIMARY KEY(contact, stage)
);
CREATE INDEX IF NOT EXISTS activity_day ON activity(day);
CREATE TABLE IF NOT EXISTS request(
    contact TEXT PRIMARY KEY REFERENCES contact(id), proof TEXT UNIQUE NOT NULL,
    received TEXT NOT NULL, mailbox TEXT NOT NULL, language TEXT NOT NULL,
    state TEXT NOT NULL, updated TEXT NOT NULL, receipt TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS history(
    id INTEGER PRIMARY KEY, contact TEXT NOT NULL REFERENCES contact(id),
    event TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS history_day ON history(day, event);
CREATE TABLE IF NOT EXISTS channel_event(
    id INTEGER PRIMARY KEY, channel TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL,
    UNIQUE(channel, state)
);
"""


def madrid_day(now):
    if now.tzinfo is None:
        raise ValueError("Se necesita una hora con zona horaria.")
    return now.astimezone(MADRID).date().isoformat()


class Ledger:
    def __init__(self, root: Path = HOME):
        root.mkdir(parents=True, mode=0o700, exist_ok=True)
        path = root / "capter.sqlite3"
        if root.is_symlink() or path.is_symlink() or root.stat().st_mode & 0o077:
            raise ValueError("El registro necesita un directorio privado (0700) sin enlaces.")
        fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            if os.fstat(fd).st_mode & 0o077:
                raise ValueError("El registro debe ser privado (0600).")
        finally:
            os.close(fd)
        self.db = sqlite3.connect(path, isolation_level=None, timeout=5)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(SCHEMA)
        with self.transaction():
            self.db.execute("INSERT OR IGNORE INTO meta VALUES('key', ?)", (secrets.token_hex(32),))
            self.secret = bytes.fromhex(self.get("key"))

    @contextmanager
    def transaction(self):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.commit()
        except BaseException:
            self.db.rollback()
            raise

    def close(self):
        self.db.close()

    def get(self, name):
        row = self.db.execute("SELECT value FROM meta WHERE name=?", (name,)).fetchone()
        return row[0] if row else None

    def put(self, name, value):
        self.db.execute("INSERT OR REPLACE INTO meta VALUES(?, ?)", (name, value))

    def fingerprint(self, namespace, value):
        if not value:
            return None
        return hmac.digest(self.secret, f"{namespace}:{value}".encode(), "sha256").hex()

    def record(self, contact, event, now):
        self.db.execute("INSERT INTO history(contact, event, day, at) VALUES(?,?,?,?)",
                        (contact, event, madrid_day(now), now.isoformat()))

    def import_history(self, snapshot: Snapshot):
        with self.transaction():
            known = {row[0] for row in self.db.execute("SELECT id FROM contact WHERE id LIKE 'MP-%'")}
            if known - {r.lead for r in snapshot.records}:
                raise ValueError("Faltan fichas anteriores. Se conserva el registro completo.")
            for r in snapshot.records:
                email = self.fingerprint("email", r.mailbox)
                thread = self.fingerprint("thread", r.thread)
                previous = self.db.execute("SELECT * FROM contact WHERE id=?", (r.lead,)).fetchone()
                if previous and any(old and new and old != new for old, new in
                                    [(previous["email_key"], email), (previous["thread_key"], thread)]):
                    raise ValueError(f"{r.lead} ha cambiado de identidad o hilo. Conciliar antes de importar.")
                self.db.execute("""
                    INSERT INTO contact VALUES(?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                    email_key=coalesce(email_key,excluded.email_key),
                    thread_key=coalesce(thread_key,excluded.thread_key),
                    held=max(held,excluded.held), excluded=max(contact.excluded,excluded.excluded),
                    contacted=max(contacted,excluded.contacted), linked=max(linked,excluded.linked)
                """, (r.lead, email, thread, r.blocked, r.excluded, r.touched, "access" in r.activity))
                for stage, day in r.activity.items():
                    self.db.execute("""INSERT INTO activity VALUES(?,?,?)
                        ON CONFLICT(contact,stage) DO UPDATE SET day=max(day,excluded.day)""", (r.lead, stage, day))
            # Importing an old file cannot lift a manual freeze or remove a suppression.
            self.put("snapshot", json.dumps(snapshot.summary()))
            self.put("enabled", "yes" if snapshot.enabled else "no")
            self.put("limit", str(snapshot.limit))
            self.put("bounces", str(snapshot.bounces))
            self.db.execute("""UPDATE request SET state='blocked' WHERE state='draft' AND EXISTS (
                SELECT 1 FROM contact c JOIN contact alias
                ON c.email_key=alias.email_key OR c.thread_key=alias.thread_key
                WHERE c.id=request.contact AND (alias.held OR alias.linked OR alias.id<>c.id))""")

    def identities(self, email, thread):
        mailbox, key = address(email), thread_id(thread)
        if not mailbox or not key:
            raise ValueError("Falta dirección o hilo Gmail verificable.")
        return self.fingerprint("email", mailbox), self.fingerprint("thread", key)

    def capacity(self, now):
        day = madrid_day(now)
        previous = self.db.execute("SELECT count(*) FROM activity WHERE day=?", (day,)).fetchone()[0]
        events = dict(self.db.execute("SELECT event,count(*) FROM history WHERE day=? GROUP BY event", (day,)))
        limit = min(int(self.get("limit") or 0), 10)
        pauses = []
        if not self.get("snapshot"):
            pauses.append("sin_historico")
        elif self.get("enabled") != "yes":
            pauses.append("pausa_origen")
        if self.get("pause"):
            pauses.append(self.get("pause"))
        if events.get("bounced", 0) >= int(self.get("bounces") or 3):
            pauses.append("rebotes")
        # Each reservation consumes a slot, even after a crash or an unconfirmed click.
        used = previous + events.get("reserved", 0)
        if used >= limit and limit:
            pauses.append("cupo")
        return {"day": day, "limit": limit, "legacy": previous, "reserved": events.get("reserved", 0),
                "sent": events.get("sent", 0), "bounced": events.get("bounced", 0),
                "remaining": 0 if pauses else limit - used, "pauses": pauses}

    def status(self, now):
        cutoff = (now.astimezone(dt.timezone.utc) - WINDOW).isoformat(timespec="microseconds")
        queue = [dict(row) for row in self.db.execute("""
            SELECT contact, CASE WHEN state='draft' AND julianday(received)<julianday(?) THEN 'expired' ELSE state END AS state,
                   mailbox, language, received FROM request
            WHERE state IN ('draft','reserved','unknown') ORDER BY received""", (cutoff,))]
        totals = dict(self.db.execute("SELECT state,count(*) FROM request GROUP BY state"))
        expired = sum(row["state"] == "expired" for row in queue)
        if expired:
            totals.update(expired=expired, draft=totals["draft"] - expired)
        return {"snapshot": json.loads(self.get("snapshot") or "{}"), "capacity": self.capacity(now),
                "queue": queue, "totals": totals}
