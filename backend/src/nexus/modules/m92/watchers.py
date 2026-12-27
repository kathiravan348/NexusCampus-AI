"""M92 who can be chosen to watch (D349), from the roles in force. Being here lets nobody watch: a choice does."""

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.modules.m52.models import DriverAssignment

#: Teachers and administrators; at the gate also the people who record there, but never for a classroom.
CLASSROOM = ("m17.attendance.mark", "m02.role.manage")
ELSEWHERE = "m60.gate.record"

_ROLES = text(
    "SELECT DISTINCT rp.id, rp.person_id, p.legal_name, c.id AS campus_id, "
    "  bool_or(r.permission_code = ANY(:classroom)) OVER (PARTITION BY rp.id, c.id) AS classroom "
    "FROM role_profiles rp "
    "JOIN people p ON p.id = rp.person_id AND p.tenant_id = rp.tenant_id AND p.retention_state = 'active' "
    "JOIN users u ON u.person_id = rp.person_id AND u.tenant_id = rp.tenant_id AND u.status = 'active' "
    "JOIN campuses c ON c.institution_id = rp.institution_id AND (rp.campus_id IS NULL OR rp.campus_id = c.id) "
    "JOIN institutions i ON i.id = c.institution_id "
    "JOIN role_assignments a ON a.user_id = u.id AND a.tenant_id = u.tenant_id "
    "  AND a.effective_from <= :today AND (a.effective_to IS NULL OR a.effective_to >= :today) "
    "JOIN role_permissions r ON r.role_id = a.role_id AND r.tenant_id = a.tenant_id "
    "  AND r.permission_code = ANY(:codes) "
    "LEFT JOIN class_groups g ON a.scope_kind = 'class' AND g.id = a.scope_target_id "
    "WHERE rp.kind = 'staff' AND rp.status = 'active' AND rp.effective_from <= :today "
    "  AND (rp.effective_to IS NULL OR rp.effective_to >= :today) "
    "  AND CASE a.scope_kind WHEN 'group' THEN a.scope_target_id = i.group_id "
    "    WHEN 'institution' THEN a.scope_target_id = i.id WHEN 'campus' THEN a.scope_target_id = c.id "
    "    WHEN 'class' THEN g.campus_id = c.id ELSE false END "
    "ORDER BY p.legal_name, rp.id, c.id"
)


@dataclass
class Watcher:
    person_id: str
    name: str
    campuses: list[str] = field(default_factory=list)
    classrooms: list[str] = field(default_factory=list)

    def may(self, campus_id: str, *, classroom: bool) -> bool:
        return campus_id in (self.classrooms if classroom else self.campuses)


async def watchers(db: AsyncSession, today: date) -> dict[str, Watcher]:
    """Staff who can be chosen today, by staff profile, with the campuses where a role in force lets them (RLS)."""
    codes = [*CLASSROOM, ELSEWHERE]
    rows = await db.execute(_ROLES, {"today": today, "classroom": list(CLASSROOM), "codes": codes})
    driving = select(DriverAssignment.driver_staff_profile_id).where(
        DriverAssignment.valid_from <= today,
        or_(DriverAssignment.valid_to.is_(None), DriverAssignment.valid_to >= today),
    )
    drivers = set(await db.scalars(driving))
    found: dict[str, Watcher] = {}
    for row in rows:
        one = found.setdefault(row.id, Watcher(row.person_id, row.legal_name))
        one.campuses.append(row.campus_id)
        if row.classroom and row.id not in drivers:
            one.classrooms.append(row.campus_id)
    return found
