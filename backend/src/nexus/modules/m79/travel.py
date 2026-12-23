"""What may travel between a campus server and here (D301): the L3 changes and the reads their screens need.

Both sides use this list. Everything else needs the internet, so health, safeguarding, fees or messages can never lie on
a campus server.
"""

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Change:
    """One change that a campus server may hold and send on. `place`: the field that says where it belongs."""

    path: re.Pattern[str]
    module: str
    operation: str
    summary_key: str
    safety: bool
    #: 0 goes first: emergencies and gates before tills (ARCHITECTURE §5).
    priority: int
    #: Set when other people on the campus may see the held entry in this list.
    place: str | None = None
    merge_rule: str = "append-only"


def _change(
    path: str, module: str, operation: str, key: str, safety: bool, priority: int, place: str | None = None
) -> Change:
    return Change(re.compile(path), module, operation, f"m79.conflict.{key}", safety, priority, place)


_ID = r"/[A-Za-z0-9_~-][A-Za-z0-9._~-]{0,199}"
#: Only entries that are added, never ones that replace something. A new kind that replaces a record must first bring
#: the step that applies it after `keep_client`; a test watches this.
CHANGES = (
    _change("/emergency-events", "M85", "event.start", "other", True, 0),
    _change(f"/emergency-events{_ID}/end", "M85", "event.end", "other", True, 0),
    _change(f"/emergency-events{_ID}/cancel", "M85", "event.cancel", "other", True, 0),
    _change("/muster-entries", "M85", "muster.record", "musterMarked", True, 0, "eventId"),
    _change("/reunifications", "M85", "reunification.record", "other", True, 0, "eventId"),
    _change("/gate-log", "M60", "gate.record", "gateRecorded", True, 1, "campusId"),
    _change("/boarding-scans", "M52", "boarding.scan", "other", True, 1, "tripId"),
    _change(f"/transport-trips{_ID}/status", "M52", "trip.status", "other", True, 1),
    _change("/access-taps", "M56", "access.tap", "other", False, 2),
    _change("/pos-sales", "M54", "pos.sale", "walletDebited", False, 2),
)

#: First part of the path → the module it is kept for. `M10` is what every screen needs to open.
READS = {
    **dict.fromkeys(("me", "tenant", "theme", "fonts", "texts", "entitlements", "locale-settings"), "M10"),
    **dict.fromkeys(("people", "learners", "visitor-passes", "gate-log", "gate-restrictions"), "M60"),
    **dict.fromkeys(("transport-routes", "vehicles", "driver-assignments", "stop-assignments"), "M52"),
    **dict.fromkeys(("transport-trips", "boarding-scans"), "M52"),
    **dict.fromkeys(("menu-items", "daily-menus", "meal-plans", "pre-orders", "pos-sales"), "M54"),
    **dict.fromkeys(("campus-cards", "access-taps"), "M56"),
    **dict.fromkeys(("emergency-events", "emergency-broadcasts", "crisis-log", "muster-entries"), "M85"),
    **dict.fromkeys(("reunifications", "guardian-relationships", "authorised-pickups"), "M85"),
}
API = "/api/v1"
_READ = re.compile(rf"/([a-z-]{{1,40}})({_ID})?")


def change_of(method: str, path: str) -> Change | None:
    """`path` without `/api/v1`."""
    return next((c for c in CHANGES if method == "POST" and c.path.fullmatch(path)), None)


def read_of(path: str) -> str | None:
    """The module a read is kept for, or None when it needs the internet."""
    found = _READ.fullmatch(path)
    return READS.get(found[1]) if found else None
