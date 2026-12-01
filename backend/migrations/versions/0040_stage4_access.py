"""Add the frozen Stage 4 permission catalogue (NEX-280, D96)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040_stage4_access"
down_revision: str | None = "0039_rollover"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m29.curriculum.read", False, "m29.permission.curriculumRead"),
    ("m29.curriculum.manage", False, "m29.permission.curriculumManage"),
    ("m29.lessonplan.write", False, "m29.permission.lessonplanWrite"),
    ("m29.lessonplan.review", False, "m29.permission.lessonplanReview"),
    ("m30.course.read", False, "m30.permission.courseRead"),
    ("m30.course.manage", False, "m30.permission.courseManage"),
    ("m30.discussion.moderate", False, "m30.permission.discussionModerate"),
    ("m31.content.read", False, "m31.permission.contentRead"),
    ("m31.content.manage", False, "m31.permission.contentManage"),
    ("m31.content.publish", False, "m31.permission.contentPublish"),
    ("m32.assignment.read", False, "m32.permission.assignmentRead"),
    ("m32.assignment.manage", False, "m32.permission.assignmentManage"),
    ("m32.submission.mark", True, "m32.permission.submissionMark"),
    ("m33.test.read", False, "m33.permission.testRead"),
    ("m33.test.manage", False, "m33.permission.testManage"),
    ("m33.bank.manage", False, "m33.permission.bankManage"),
    ("m33.response.mark", True, "m33.permission.responseMark"),
    ("m34.proctoring.manage", False, "m34.permission.proctoringManage"),
    ("m34.flag.review", True, "m34.permission.flagReview"),
    ("m35.tutor.manage", False, "m35.permission.tutorManage"),
    ("m35.mastery.read", True, "m35.permission.masteryRead"),
    ("m35.transcript.read", True, "m35.permission.transcriptRead"),
    ("m36.live.read", False, "m36.permission.liveRead"),
    ("m36.live.host", False, "m36.permission.liveHost"),
    ("m37.diary.read", True, "m37.permission.diaryRead"),
    ("m37.diary.record", True, "m37.permission.diaryRecord"),
    ("m37.pickup.check", True, "m37.permission.pickupCheck"),
    ("m38.plan.read", True, "m38.permission.planRead"),
    ("m38.plan.manage", True, "m38.permission.planManage"),
    ("m39.library.read", False, "m39.permission.libraryRead"),
    ("m39.catalogue.manage", False, "m39.permission.catalogueManage"),
    ("m39.circulation.manage", False, "m39.permission.circulationManage"),
    ("m40.series.read", False, "m40.permission.seriesRead"),
    ("m40.series.manage", False, "m40.permission.seriesManage"),
    ("m40.doubt.answer", False, "m40.permission.doubtAnswer"),
    ("m41.course.read", False, "m41.permission.courseRead"),
    ("m41.course.manage", False, "m41.permission.courseManage"),
    ("m41.booking.manage", False, "m41.permission.bookingManage"),
    ("m42.registration.read", False, "m42.permission.registrationRead"),
    ("m42.registration.decide", False, "m42.permission.registrationDecide"),
    ("m42.audit.read", True, "m42.permission.auditRead"),
    ("m43.store.read", False, "m43.permission.storeRead"),
    ("m43.store.manage", False, "m43.permission.storeManage"),
    ("m43.order.read", True, "m43.permission.orderRead"),
    ("m44.survey.read", False, "m44.permission.surveyRead"),
    ("m44.survey.manage", False, "m44.permission.surveyManage"),
    ("m44.results.read", True, "m44.permission.resultsRead"),
    ("m45.credential.read", False, "m45.permission.credentialRead"),
    ("m45.credential.issue", True, "m45.permission.credentialIssue"),
    ("m46.risk.read", True, "m46.permission.riskRead"),
    ("m46.intervention.manage", True, "m46.permission.interventionManage"),
    ("m91.media.read", False, "m91.permission.mediaRead"),
    ("m91.media.manage", False, "m91.permission.mediaManage"),
    ("m91.portfolio.read", False, "m91.permission.portfolioRead"),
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
