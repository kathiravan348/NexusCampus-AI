"""Roles the demo schools made themselves, next to the product's own (NEX-889, NEX-894)."""

from typing import Any

from nexus.demo.institutions import Institution
from nexus.demo.structure import Tables

#: What everyone on the staff may do: read notices and policies, clock in, ask for leave or help, report a repair, and
#: see the own hours, payslips, reviews and courses.
_EVERYONE = (
    "m07.preference.manage",
    "m24.notices.read",
    "m48.payslip.read",
    "m49.attendance.clock",
    "m49.attendance.read",
    "m49.leave.request",
    "m50.appraisal.read",
    "m50.pd.read",
    "m59.booking.create",
    "m59.booking.read",
    "m59.ticket.create",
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
        _staff(
            "m01.institution.read",
            "m02.user.read",
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m18.fees.manage",
            "m18.fees.read",
            "m19.accounts.manage",
            "m19.accounts.read",
            "m28.dashboards.read",
            "m47.staff.read",
            "m48.filing.manage",
            "m48.payroll.read",
            "m48.payroll.run",
            "m57.inventory.read",
            "m58.invoice.match",
            "m58.procurement.read",
            "m74.reports.read",
            "m74.reports.run",
            "m87.aid.read",
        ),
    ),
    "office": (
        "Office staff",
        _staff(
            "m01.institution.read",
            "m02.user.read",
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
            "m28.dashboards.read",
            "m57.inventory.manage",
            "m57.inventory.read",
            "m57.stockcount.record",
            "m58.procurement.read",
            "m58.requisition.create",
            "m55.pos.sell",
            "m55.store.manage",
            "m55.store.read",
            "m56.wallet.manage",
            "m56.wallet.read",
            "m60.visitor.manage",
            "m60.visitor.read",
            "m64.events.manage",
            "m64.events.read",
            "m66.trips.read",
            "m85.emergency.read",
        ),
    ),
    "nurse": (
        "School nurse",
        _staff(
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m61.health.read",
            "m61.health.record",
            "m61.medication.administer",
            "m85.emergency.read",
            "m85.muster.record",
        ),
    ),
    "counsellor": (
        "Counsellor",
        _staff(
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m62.behaviour.read",
            "m62.behaviour.record",
            "m62.counselling.manage",
            "m62.safeguarding.manage",
        ),
    ),
    "canteen": ("Canteen staff", _staff("m13.learner.read", "m54.menu.manage", "m54.menu.read", "m54.pos.sell")),
    "sports": (
        "Sports teacher",
        _staff("m13.learner.read", "m15.structure.read", "m65.fitness.record", "m65.sports.manage", "m65.sports.read"),
    ),
    "lab": (
        "Laboratory staff",
        _staff(
            "m57.inventory.read",
            "m57.stockcount.record",
            "m58.requisition.create",
            "m89.lab.manage",
            "m89.lab.read",
            "m89.lab.record",
        ),
    ),
    "library": ("Librarian", _staff("m39.catalogue.manage", "m39.circulation.manage", "m39.library.read")),
    "transport": (
        "Bus staff",
        _staff("m52.attendance.take", "m52.boarding.record", "m52.leader.mark", "m52.transport.read"),
    ),
    "warden": (
        "Hostel warden",
        _staff(
            "m13.learner.read",
            "m14.family.read",
            "m15.structure.read",
            "m53.hostel.manage",
            "m53.hostel.read",
            "m53.outpass.approve",
            "m53.rollcall.record",
        ),
    ),
    "placement": (
        "Placement officer",
        _staff(
            "m13.learner.read",
            "m15.structure.read",
            "m67.match.decide",
            "m67.placement.manage",
            "m67.placement.read",
            "m68.internship.manage",
            "m68.internship.read",
        ),
    ),
    "gate": ("Campus care", _staff("m60.gate.record", "m60.pickup.verify", "m60.visitor.read")),
}

#: Role → the module without which nobody needs it.
_ONLY_WITH = {"warden": "M53", "placement": "M67"}


def tables(school: Institution) -> Tables:
    prefix = f"rol-{school.tenant_id}-"
    off = {role for role, module in _ONLY_WITH.items() if module in school.without}
    own = {key: one for key, one in OWN_ROLES.items() if key not in off}
    base: dict[str, Any] = {"tenant_id": school.tenant_id, "system": False, "allowed_scope_kinds": ["institution"]}
    roles = [{"id": f"{prefix}{key}", "name": name, **base} for key, (name, _) in own.items()]
    rights = [
        {"role_id": f"{prefix}{key}", "permission_code": code, "tenant_id": school.tenant_id}
        for key, (_, codes) in own.items()
        for code in codes
    ]
    return [("roles", roles), ("role_permissions", rights)]
