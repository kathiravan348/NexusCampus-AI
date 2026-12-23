"""What a campus server keeps, encrypted on its disk (D301, D216 rule 8).

SQLite with AES-GCM values. Readable without the key are only times, counts, module numbers and keyed hashes: no name,
address, search word or cookie. The key lies in a file of its own, so a stolen disk or backup of the data folder alone
tells nothing.
"""

import base64
import hmac
import json
import os
import sqlite3
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_TABLES = """
CREATE TABLE IF NOT EXISTS facts (id TEXT PRIMARY KEY, value BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, owner TEXT NOT NULL, ends TEXT NOT NULL, value BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS copies (owner TEXT NOT NULL, id TEXT NOT NULL, module TEXT NOT NULL, at TEXT NOT NULL,
    items INTEGER NOT NULL, value BLOB NOT NULL, PRIMARY KEY (owner, id));
CREATE TABLE IF NOT EXISTS waiting (id TEXT PRIMARY KEY, priority INTEGER NOT NULL, at TEXT NOT NULL,
    value BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, at TEXT NOT NULL, value BLOB NOT NULL);
"""
#: Owner of the app's own files, which are the same for everybody.
SHARED = ""


def moment(at: datetime | None = None) -> str:
    """UTC as the contracts write it."""
    return (at or datetime.now(UTC)).astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass(frozen=True)
class Person:
    """Someone who signed in through this server, and the pass that lets it act for them."""

    owner: str
    tenant_id: str
    secret: str
    staff_profile_id: str | None
    ends: str
    cookie_id: str


@dataclass(frozen=True)
class Copy:
    path: str
    at: str
    headers: dict[str, str]
    content: bytes


@dataclass(frozen=True)
class Held:
    """A change that waits for the internet."""

    id: str
    owner: str
    secret: str
    staff_profile_id: str | None
    path: str
    key: str
    device_id: str | None
    at: str
    body: dict[str, Any]


def read_key(path: Path) -> bytes:
    """The key of the data folder; made at the first start, readable by this user only."""
    try:
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as target:
            target.write(base64.b64encode(os.urandom(32)))
    except FileExistsError:
        pass
    key = base64.b64decode(path.read_bytes().strip(), validate=True)
    if len(key) != 32:
        raise ValueError(f"{path} does not hold a key of this program")
    return key


class Store:
    def __init__(self, folder: Path, key: bytes) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        self._cipher, self._key = AESGCM(key), key
        self._db = sqlite3.connect(folder / "edge.sqlite3", isolation_level=None, check_same_thread=False)
        # A held change must survive a power cut the moment the device was told so.
        self._db.execute("PRAGMA synchronous = FULL")
        self._db.execute("PRAGMA secure_delete = ON")
        self._db.executescript(_TABLES)

    def close(self) -> None:
        self._db.close()

    def name(self, *parts: str) -> str:
        """A keyed hash: the same for the same words, meaningless without the key."""
        return hmac.new(self._key, "\x1f".join(parts).encode(), sha256).hexdigest()

    def _seal(self, place: str, value: dict[str, Any]) -> bytes:
        nonce = os.urandom(12)
        return nonce + self._cipher.encrypt(nonce, json.dumps(value, ensure_ascii=False).encode(), place.encode())

    def _open(self, place: str, sealed: bytes) -> dict[str, Any]:
        value: dict[str, Any] = json.loads(self._cipher.decrypt(sealed[:12], sealed[12:], place.encode()))
        return value

    # Facts about the server itself: its secret, the main server's address, when it last synced.
    def fact(self, name: str) -> str | None:
        row = self._db.execute("SELECT value FROM facts WHERE id = ?", (name,)).fetchone()
        return None if row is None else str(self._open(f"fact|{name}", row[0])["is"])

    def set_fact(self, name: str, value: str) -> None:
        sealed = self._seal(f"fact|{name}", {"is": value})
        self._db.execute("INSERT OR REPLACE INTO facts VALUES (?, ?)", (name, sealed))

    # People.
    def person(self, cookie: str) -> Person | None:
        row_id = self.name("cookie", cookie)
        row = self._db.execute("SELECT value, ends FROM people WHERE id = ?", (row_id,)).fetchone()
        if row is None or row[1] <= moment():
            return None
        return Person(**self._open(f"person|{row_id}", row[0]))

    def add_person(self, cookie: str, made: dict[str, Any], ends: str) -> Person:
        """`made`: the main server's answer to the question for a pass."""
        row_id, owner = self.name("cookie", cookie), self.name("user", made["userId"])
        person = Person(owner, made["tenantId"], made["secret"], made["staffProfileId"], ends, row_id)
        sealed = self._seal(f"person|{row_id}", asdict(person))
        self._db.execute("INSERT OR REPLACE INTO people VALUES (?, ?, ?, ?)", (row_id, person.owner, ends, sealed))
        return person

    def people(self) -> list[Person]:
        rows = self._db.execute(
            "SELECT id, value FROM people WHERE ends > ? ORDER BY ends DESC", (moment(),)
        ).fetchall()
        return [Person(**self._open(f"person|{row_id}", value)) for row_id, value in rows]

    def forget(self, cookie_id: str) -> None:
        """Ends one sign-in here. Copies go with a person's last sign-in; held changes stay until they were sent."""
        self._db.execute("DELETE FROM people WHERE id = ?", (cookie_id,))
        self.tidy()

    def tidy(self) -> None:
        """Copies of people whose passes are over, and app files nobody has asked for in a month."""
        self._db.execute("DELETE FROM people WHERE ends <= ?", (moment(),))
        self._db.execute("DELETE FROM copies WHERE owner <> '' AND owner NOT IN (SELECT owner FROM people)")
        self._db.execute(
            "DELETE FROM copies WHERE owner = '' AND at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')"
        )

    # Copies of what the main server answered.
    def keep(self, owner: str, path: str, module: str, headers: dict[str, str], content: bytes, items: int = 0) -> None:
        row_id, at = self.name("path", path), moment()
        value = {"path": path, "at": at, "headers": headers, "content": base64.b64encode(content).decode()}
        sealed = self._seal(f"copy|{owner}|{row_id}", value)
        self._db.execute(
            "INSERT OR REPLACE INTO copies VALUES (?, ?, ?, ?, ?, ?)", (owner, row_id, module, at, items, sealed)
        )

    def _copy(self, owner: str, row_id: str, sealed: bytes) -> Copy:
        value = self._open(f"copy|{owner}|{row_id}", sealed)
        return Copy(value["path"], value["at"], value["headers"], base64.b64decode(value["content"]))

    def copy(self, owner: str, path: str) -> Copy | None:
        row_id = self.name("path", path)
        row = self._db.execute("SELECT value FROM copies WHERE owner = ? AND id = ?", (owner, row_id)).fetchone()
        return None if row is None else self._copy(owner, row_id, row[0])

    def copies(self, owner: str, most: int = 100) -> list[Copy]:
        rows = self._db.execute(
            "SELECT id, value FROM copies WHERE owner = ? ORDER BY at DESC LIMIT ?", (owner, most)
        ).fetchall()
        return [self._copy(owner, row_id, value) for row_id, value in rows]

    def drop_copy(self, owner: str, path: str) -> None:
        self._db.execute("DELETE FROM copies WHERE owner = ? AND id = ?", (owner, self.name("path", path)))

    def served(self) -> list[tuple[str, str, int]]:
        """Module, its newest copy and how many entries are kept for it."""
        return self._db.execute(
            "SELECT module, max(at), sum(items) FROM copies WHERE owner <> '' GROUP BY module ORDER BY module"
        ).fetchall()

    # Changes that wait.
    def hold(self, held: Held, priority: int) -> None:
        """Once per person and key: a device that asks again gets the same answer."""
        sealed = self._seal(f"held|{held.id}", asdict(held))
        self._db.execute("INSERT OR IGNORE INTO waiting VALUES (?, ?, ?, ?)", (held.id, priority, held.at, sealed))

    def held(self, most: int = 100_000) -> list[Held]:
        rows = self._db.execute("SELECT id, value FROM waiting ORDER BY priority, at, id LIMIT ?", (most,)).fetchall()
        return [Held(**self._open(f"held|{row_id}", value)) for row_id, value in rows]

    def sent(self, row_id: str) -> None:
        self._db.execute("DELETE FROM waiting WHERE id = ?", (row_id,))

    def count(self) -> tuple[int, str | None]:
        """How many changes wait, and since when."""
        both = "SELECT at FROM waiting UNION ALL SELECT at FROM messages"
        row: tuple[int, str | None] = self._db.execute(f"SELECT count(*), min(at) FROM ({both})").fetchone()  # noqa: S608
        return row

    # Signed messages of door readers.
    def hold_message(self, token: str) -> None:
        row_id = self.name("message", token)
        sealed = self._seal(f"message|{row_id}", {"is": token})
        self._db.execute("INSERT OR IGNORE INTO messages VALUES (?, ?, ?)", (row_id, moment(), sealed))

    def messages(self, most: int = 500) -> list[tuple[str, str]]:
        rows = self._db.execute("SELECT id, value FROM messages ORDER BY at, id LIMIT ?", (most,)).fetchall()
        return [(row_id, str(self._open(f"message|{row_id}", value)["is"])) for row_id, value in rows]

    def message_sent(self, row_id: str) -> None:
        self._db.execute("DELETE FROM messages WHERE id = ?", (row_id,))

    def wipe(self) -> None:
        """Everything, the server's own secret too: it was retired or never let in."""
        for table in ("facts", "people", "copies", "waiting", "messages"):
            self._db.execute(f"DELETE FROM {table}")  # noqa: S608  # fixed names
        self._db.execute("VACUUM")
