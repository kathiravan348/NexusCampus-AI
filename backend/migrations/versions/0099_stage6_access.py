"""Add the frozen Stage 6 permission catalogue (NEX-606, D208)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0099_stage6_access"
down_revision: str | None = "0098_seal_aid_notes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m52.transport.read", False, "m52.permission.transportRead"),
    ("m52.transport.manage", False, "m52.permission.transportManage"),
    ("m52.boarding.record", True, "m52.permission.boardingRecord"),
    ("m53.hostel.read", False, "m53.permission.hostelRead"),
    ("m53.hostel.manage", False, "m53.permission.hostelManage"),
    ("m53.rollcall.record", False, "m53.permission.rollcallRecord"),
    ("m53.outpass.request", False, "m53.permission.outpassRequest"),
    ("m53.outpass.approve", False, "m53.permission.outpassApprove"),
    ("m54.menu.read", False, "m54.permission.menuRead"),
    ("m54.menu.manage", False, "m54.permission.menuManage"),
    ("m54.preorder.create", False, "m54.permission.preorderCreate"),
    ("m54.pos.sell", False, "m54.permission.posSell"),
    ("m55.store.read", False, "m55.permission.storeRead"),
    ("m55.store.manage", False, "m55.permission.storeManage"),
    ("m55.order.create", False, "m55.permission.orderCreate"),
    ("m55.pos.sell", False, "m55.permission.posSell"),
    ("m56.wallet.read", True, "m56.permission.walletRead"),
    ("m56.wallet.topup", True, "m56.permission.walletTopup"),
    ("m56.wallet.manage", True, "m56.permission.walletManage"),
    ("m56.limit.set", True, "m56.permission.limitSet"),
    ("m60.visitor.read", False, "m60.permission.visitorRead"),
    ("m60.visitor.manage", False, "m60.permission.visitorManage"),
    ("m60.gate.record", True, "m60.permission.gateRecord"),
    ("m60.pickup.verify", True, "m60.permission.pickupVerify"),
    ("m61.health.read", True, "m61.permission.healthRead"),
    ("m61.health.record", True, "m61.permission.healthRecord"),
    ("m61.medication.administer", True, "m61.permission.medicationAdminister"),
    ("m62.behaviour.read", True, "m62.permission.behaviourRead"),
    ("m62.behaviour.record", True, "m62.permission.behaviourRecord"),
    ("m62.counselling.manage", True, "m62.permission.counsellingManage"),
    ("m62.safeguarding.manage", True, "m62.permission.safeguardingManage"),
    ("m64.events.read", False, "m64.permission.eventsRead"),
    ("m64.events.manage", False, "m64.permission.eventsManage"),
    ("m64.registration.create", False, "m64.permission.registrationCreate"),
    ("m64.housepoints.award", False, "m64.permission.housepointsAward"),
    ("m65.sports.read", False, "m65.permission.sportsRead"),
    ("m65.sports.manage", False, "m65.permission.sportsManage"),
    ("m65.fitness.record", True, "m65.permission.fitnessRecord"),
    ("m66.trips.read", False, "m66.permission.tripsRead"),
    ("m66.trips.manage", False, "m66.permission.tripsManage"),
    ("m66.consent.give", True, "m66.permission.consentGive"),
    ("m66.rollcall.record", True, "m66.permission.rollcallRecord"),
    ("m67.placement.read", False, "m67.permission.placementRead"),
    ("m67.placement.manage", False, "m67.permission.placementManage"),
    ("m67.application.submit", False, "m67.permission.applicationSubmit"),
    ("m67.match.decide", False, "m67.permission.matchDecide"),
    ("m68.internship.read", False, "m68.permission.internshipRead"),
    ("m68.internship.manage", False, "m68.permission.internshipManage"),
    ("m68.logbook.write", False, "m68.permission.logbookWrite"),
    ("m68.logbook.approve", False, "m68.permission.logbookApprove"),
    ("m69.international.read", True, "m69.permission.internationalRead"),
    ("m69.international.manage", True, "m69.permission.internationalManage"),
    ("m69.transfer.decide", False, "m69.permission.transferDecide"),
    ("m70.alumni.read", True, "m70.permission.alumniRead"),
    ("m70.alumni.manage", True, "m70.permission.alumniManage"),
    ("m70.donation.manage", True, "m70.permission.donationManage"),
    ("m85.emergency.read", False, "m85.permission.emergencyRead"),
    ("m85.emergency.manage", False, "m85.permission.emergencyManage"),
    ("m85.muster.record", True, "m85.permission.musterRecord"),
    ("m85.broadcast.send", False, "m85.permission.broadcastSend"),
]


def upgrade() -> None:
    permissions = sa.table(
        "permissions",
        sa.column("code", sa.String),
        sa.column("module_id", sa.String),
        sa.column("sensitive", sa.Boolean),
        sa.column("description_key", sa.String),
    )
    op.bulk_insert(
        permissions,
        [{"code": c, "module_id": c[:3].upper(), "sensitive": s, "description_key": k} for c, s, k in CATALOGUE],
    )


def downgrade() -> None:
    codes = tuple(code for code, _, _ in CATALOGUE)
    conn = op.get_bind()
    for table, column in (("role_permissions", "permission_code"), ("permissions", "code")):
        rows = sa.table(table, sa.column(column, sa.String))
        conn.execute(rows.delete().where(rows.c[column].in_(codes)))
