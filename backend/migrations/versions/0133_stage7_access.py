"""Add the frozen Stage 7 permission catalogue (NEX-685, D284)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0133_stage7_access"
down_revision: str | None = "0132_m70_appeals_refund_entry"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m73.group.read", False, "m73.permission.groupRead"),
    ("m73.catalogue.manage", False, "m73.permission.catalogueManage"),
    ("m73.settings.manage", False, "m73.permission.settingsManage"),
    ("m73.franchise.manage", True, "m73.permission.franchiseManage"),
    ("m73.comparison.decide", False, "m73.permission.comparisonDecide"),
    ("m74.reports.read", False, "m74.permission.reportsRead"),
    ("m74.reports.manage", False, "m74.permission.reportsManage"),
    ("m74.reports.run", False, "m74.permission.reportsRun"),
    ("m74.reports.export", True, "m74.permission.reportsExport"),
    ("m74.schedules.manage", True, "m74.permission.schedulesManage"),
    ("m74.dashboards.manage", False, "m74.permission.dashboardsManage"),
    ("m75.integrations.read", False, "m75.permission.integrationsRead"),
    ("m75.integrations.manage", True, "m75.permission.integrationsManage"),
    ("m75.apiclients.manage", True, "m75.permission.apiclientsManage"),
    ("m75.webhooks.manage", True, "m75.permission.webhooksManage"),
    ("m76.marketplace.read", False, "m76.permission.marketplaceRead"),
    ("m76.extensions.install", True, "m76.permission.extensionsInstall"),
    ("m76.extensions.approve", True, "m76.permission.extensionsApprove"),
    ("m77.apps.read", False, "m77.permission.appsRead"),
    ("m77.apps.manage", False, "m77.permission.appsManage"),
    ("m77.releases.submit", True, "m77.permission.releasesSubmit"),
    ("m78.website.read", False, "m78.permission.websiteRead"),
    ("m78.website.manage", False, "m78.permission.websiteManage"),
    ("m78.pages.publish", True, "m78.permission.pagesPublish"),
    ("m79.edge.read", False, "m79.permission.edgeRead"),
    ("m79.edge.manage", True, "m79.permission.edgeManage"),
    ("m79.enrolment.decide", True, "m79.permission.enrolmentDecide"),
    ("m79.conflicts.resolve", True, "m79.permission.conflictsResolve"),
    ("m80.devices.read", False, "m80.permission.devicesRead"),
    ("m80.devices.manage", True, "m80.permission.devicesManage"),
    ("m80.access.read", True, "m80.permission.accessRead"),
    ("m80.energy.decide", False, "m80.permission.energyDecide"),
    ("m81.sustainability.read", False, "m81.permission.sustainabilityRead"),
    ("m81.sustainability.manage", False, "m81.permission.sustainabilityManage"),
    ("m81.reports.approve", False, "m81.permission.reportsApprove"),
    ("m82.trust.read", False, "m82.permission.trustRead"),
    ("m82.residency.read", True, "m82.permission.residencyRead"),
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
