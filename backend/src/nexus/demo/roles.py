"""Roles the demo schools made themselves, next to the product's own (NEX-889, NEX-894)."""

from typing import Any

from nexus.demo.institutions import Institution
from nexus.demo.structure import Tables

#: What everyone on the staff may do: read notices and policies, clock in, ask for leave or help, see the own payslip.
_EVERYONE = (
    "m07.preference.manage",
    "m24.notices.read",
    "m48.payslip.read",
    "m49.attendance.clock",
    "m49.leave.request",
    "m63.ticket.create",
    "m63.ticket.read",
    "m90.policy.acknowledge",
    "m90.policy.read",
)


def _staff(*codes: str) -> tuple[str, ...]:
    return tuple(sorted((*_EVERYONE, *codes)))


#: Roles the school made itself, with their rights (codes of `docs/CONTRACTS.md`).
OWN_ROLES: dict[str, tuple[str, tuple[str, ...]]] = {
    "accounts": (
        "Accountant",
        (
            "m01.institution.read",
            "m02.user.read",
            "m07.preference.manage",
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m18.fees.manage",
            "m18.fees.read",
            "m19.accounts.manage",
            "m19.accounts.read",
            "m24.notices.read",
            "m28.dashboards.read",
            "m49.attendance.clock",
            "m49.leave.request",
            "m58.invoice.match",
            "m58.procurement.read",
            "m74.reports.read",
            "m74.reports.run",
            "m87.aid.read",
            "m90.policy.acknowledge",
            "m90.policy.read",
        ),
    ),
    "office": (
        "Office staff",
        (
            "m01.institution.read",
            "m02.user.read",
            "m07.preference.manage",
            "m12.admissions.manage",
            "m12.admissions.read",
            "m13.learner.manage",
            "m13.learner.read",
            "m14.family.manage",
            "m14.family.read",
            "m15.structure.read",
            "m16.timetable.read",
            "m17.attendance.read",
            "m17.leave.decide",
            "m18.fees.read",
            "m23.documents.issue",
            "m23.documents.read",
            "m24.notices.publish",
            "m24.notices.read",
            "m28.dashboards.read",
            "m49.attendance.clock",
            "m49.leave.request",
            "m60.visitor.manage",
            "m60.visitor.read",
            "m63.ticket.create",
            "m63.ticket.read",
            "m90.policy.acknowledge",
            "m90.policy.read",
        ),
    ),
    "lab": ("Laboratory staff", _staff("m89.lab.manage", "m89.lab.read", "m89.lab.record")),
    "library": ("Librarian", _staff("m39.catalogue.manage", "m39.circulation.manage", "m39.library.read")),
    "transport": (
        "Bus staff",
        _staff("m52.attendance.take", "m52.boarding.record", "m52.leader.mark", "m52.transport.read"),
    ),
    "gate": ("Campus care", _staff("m60.gate.record", "m60.pickup.verify", "m60.visitor.read")),
}


def tables(school: Institution) -> Tables:
    prefix = f"rol-{school.tenant_id}-"
    base: dict[str, Any] = {"tenant_id": school.tenant_id, "system": False, "allowed_scope_kinds": ["institution"]}
    roles = [{"id": f"{prefix}{key}", "name": name, **base} for key, (name, _) in OWN_ROLES.items()]
    rights = [
        {"role_id": f"{prefix}{key}", "permission_code": code, "tenant_id": school.tenant_id}
        for key, (_, codes) in OWN_ROLES.items()
        for code in codes
    ]
    return [("roles", roles), ("role_permissions", rights)]
