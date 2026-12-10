"""Add the frozen Stage 5 permission catalogue (NEX-439, D173)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0072_stage5_access"
down_revision: str | None = "0071_seal_early_warning_media"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m47.staff.read", True, "m47.permission.staffRead"),
    ("m47.staff.manage", True, "m47.permission.staffManage"),
    ("m47.recruitment.read", True, "m47.permission.recruitmentRead"),
    ("m47.recruitment.manage", True, "m47.permission.recruitmentManage"),
    ("m47.screening.decide", True, "m47.permission.screeningDecide"),
    ("m48.payroll.read", True, "m48.permission.payrollRead"),
    ("m48.payroll.run", True, "m48.permission.payrollRun"),
    ("m48.payslip.read", True, "m48.permission.payslipRead"),
    ("m48.filing.manage", True, "m48.permission.filingManage"),
    ("m49.attendance.read", False, "m49.permission.attendanceRead"),
    ("m49.attendance.clock", False, "m49.permission.attendanceClock"),
    ("m49.leave.request", True, "m49.permission.leaveRequest"),
    ("m49.leave.approve", True, "m49.permission.leaveApprove"),
    ("m49.policy.manage", False, "m49.permission.policyManage"),
    ("m50.appraisal.read", True, "m50.permission.appraisalRead"),
    ("m50.appraisal.manage", True, "m50.permission.appraisalManage"),
    ("m50.observation.record", True, "m50.permission.observationRecord"),
    ("m50.pd.read", False, "m50.permission.pdRead"),
    ("m51.cover.read", False, "m51.permission.coverRead"),
    ("m51.cover.manage", False, "m51.permission.coverManage"),
    ("m57.inventory.read", False, "m57.permission.inventoryRead"),
    ("m57.inventory.manage", False, "m57.permission.inventoryManage"),
    ("m57.stockcount.record", False, "m57.permission.stockcountRecord"),
    ("m58.procurement.read", False, "m58.permission.procurementRead"),
    ("m58.requisition.create", False, "m58.permission.requisitionCreate"),
    ("m58.procurement.manage", False, "m58.permission.procurementManage"),
    ("m58.invoice.match", False, "m58.permission.invoiceMatch"),
    ("m59.booking.read", False, "m59.permission.bookingRead"),
    ("m59.booking.create", False, "m59.permission.bookingCreate"),
    ("m59.ticket.create", False, "m59.permission.ticketCreate"),
    ("m59.facility.manage", False, "m59.permission.facilityManage"),
    ("m63.ticket.read", True, "m63.permission.ticketRead"),
    ("m63.ticket.create", True, "m63.permission.ticketCreate"),
    ("m63.ticket.manage", True, "m63.permission.ticketManage"),
    ("m71.research.read", False, "m71.permission.researchRead"),
    ("m71.research.manage", False, "m71.permission.researchManage"),
    ("m71.ethics.decide", False, "m71.permission.ethicsDecide"),
    ("m72.accreditation.read", False, "m72.permission.accreditationRead"),
    ("m72.accreditation.manage", False, "m72.permission.accreditationManage"),
    ("m87.aid.read", True, "m87.permission.aidRead"),
    ("m87.application.submit", True, "m87.permission.applicationSubmit"),
    ("m87.aid.manage", True, "m87.permission.aidManage"),
    ("m88.archive.read", True, "m88.permission.archiveRead"),
    ("m88.archive.manage", True, "m88.permission.archiveManage"),
    ("m88.return.manage", False, "m88.permission.returnManage"),
    ("m89.lab.read", False, "m89.permission.labRead"),
    ("m89.lab.record", False, "m89.permission.labRecord"),
    ("m89.signoff.record", False, "m89.permission.signoffRecord"),
    ("m89.lab.manage", False, "m89.permission.labManage"),
    ("m90.governance.read", False, "m90.permission.governanceRead"),
    ("m90.governance.manage", False, "m90.permission.governanceManage"),
    ("m90.policy.read", False, "m90.permission.policyRead"),
    ("m90.policy.acknowledge", False, "m90.permission.policyAcknowledge"),
    ("m90.policy.manage", False, "m90.permission.policyManage"),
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
