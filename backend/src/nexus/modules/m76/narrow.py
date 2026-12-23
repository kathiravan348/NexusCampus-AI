"""What a person may read while an extension asks for them (M76, D295).

`X-Nexus-Extension: <install id>` only takes rights away: a person who sets it themselves loses rights and gains none.
Left are the rights that are approved for the install, named as API scopes of its version, held by the person, and open
to outside code at all; each only at places inside those of the approver.
"""

from collections.abc import Mapping

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import EXTENSION_HEADER, SAFE_METHODS

_INSTALL = text(
    "SELECT i.grants, v.api_scopes FROM extension_installs i JOIN extension_versions v ON v.id = i.version_id "
    "JOIN marketplace_extensions e ON e.id = v.extension_id "
    "WHERE i.id = :id AND i.status = 'installed' AND e.status <> 'withdrawn'"
)
#: Every place that contains the given one, itself included.
_AROUND = text(
    "WITH c AS (SELECT campus_id AS campus, institution_id AS inst FROM class_groups "
    "WHERE :kind = 'class' AND id = :id "
    "UNION ALL SELECT id, institution_id FROM campuses WHERE :kind = 'campus' AND id = :id "
    "UNION ALL SELECT NULL, id FROM institutions WHERE :kind = 'institution' AND id = :id) "
    "SELECT 'campus' AS kind, campus AS id FROM c WHERE campus IS NOT NULL "
    "UNION SELECT 'institution', inst FROM c "
    "UNION SELECT 'group', i.group_id FROM institutions i JOIN c ON c.inst = i.id WHERE i.group_id IS NOT NULL"
)
Place = tuple[str, str | None]


def _refused() -> ApiError:
    return ApiError(403, "forbidden", "This extension may not read this.")


async def extension_places(
    request: Request,
    db: AsyncSession,
    tenant_id: str,
    held: Mapping[str, tuple[Place, ...]],
    open_codes: tuple[str, ...],
) -> dict[str, tuple[Place, ...]]:
    """The person's rights (`held`), narrowed; 403 when none of `open_codes` is left."""
    if request.method not in SAFE_METHODS or not open_codes or not await module_enabled(db, tenant_id, "M76"):
        raise _refused()
    install_id = request.headers.get(EXTENSION_HEADER, "")
    row = (await db.execute(_INSTALL, {"id": install_id})).one_or_none() if "\x00" not in install_id else None
    if row is None:
        raise _refused()
    given: dict[str, set[Place]] = {}
    for item in row.grants:
        given.setdefault(item["code"], set()).add((item["kind"], item["targetId"]))
    around: dict[Place, set[Place]] = {}
    left: dict[str, tuple[Place, ...]] = {}
    for code in set(row.api_scopes) & given.keys() & held.keys():
        kept = []
        for place in held[code]:
            if place not in around:
                found = await db.execute(_AROUND, {"kind": place[0], "id": place[1]})
                around[place] = {place, *((kind, target) for kind, target in found)}
            # A person's own records are theirs to show to an extension that is approved for this right.
            if place[0] == "own" or around[place] & given[code]:
                kept.append(place)
        if kept:
            left[code] = tuple(kept)
    if not left.keys() & set(open_codes):
        raise _refused()
    return left
