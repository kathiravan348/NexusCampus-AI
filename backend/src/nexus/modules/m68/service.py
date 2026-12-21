"""M68 tenant and actor scope."""

from sqlalchemy import Select, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m54.service import values
from nexus.modules.m67.service import own_learners, reveal_reasons, reveal_text, staff_actor
from nexus.modules.m68.models import EmployerReview, Internship, LogbookEntry, LogbookSummary
from nexus.modules.m68.schemas import EmployerReviewOut, InternshipOut, LogbookEntryOut, LogbookSummaryOut

READ = "m68.internship.read"
MANAGE = "m68.internship.manage"
WRITE = "m68.logbook.write"
APPROVE = "m68.logbook.approve"


def own(auth: Authorized) -> Select[str]:
    return select(Internship.id).where(Internship.learner_id.in_(own_learners(auth)))


async def mentored(auth: Authorized) -> Select[str]:
    staff = await staff_actor(auth)
    return select(Internship.id).where(Internship.mentor_staff_profile_id == staff)


async def row_of[Row: (Internship, LogbookEntry, EmployerReview, LogbookSummary)](
    auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(model.id == row_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def scoped(auth: Authorized, row_id: str, *, write: bool = False) -> Internship:
    row = await row_of(auth, Internship, row_id, lock=write)
    if auth.grants.has(MANAGE) or row.mentor_staff_profile_id == await staff_actor(auth):
        return row
    if not write and await auth.ctx.db.scalar(own(auth).where(Internship.id == row.id)):
        return row
    raise not_found()


async def own_internship(auth: Authorized, row_id: str) -> Internship:
    row = await row_of(auth, Internship, row_id, lock=True)
    if not await auth.ctx.db.scalar(own(auth).where(Internship.id == row.id)):
        raise not_found()
    return row


async def internship_out(row: Internship, cipher: FieldCipher) -> InternshipOut:
    return InternshipOut.model_validate(
        {
            **values(row, InternshipOut, "terminated_reason"),
            "terminated_reason": await reveal_text(
                cipher, row.tenant_id, "internships.terminated_reason", row.terminated_reason, 300
            ),
        }
    )


async def entry_out(row: LogbookEntry, cipher: FieldCipher) -> LogbookEntryOut:
    return LogbookEntryOut.model_validate(
        {
            **values(row, LogbookEntryOut, "tasks", "learning", "supervisor_comment"),
            "tasks": await reveal_text(cipher, row.tenant_id, "logbook_entries.tasks", row.tasks, 2000),
            "learning": await reveal_text(cipher, row.tenant_id, "logbook_entries.learning", row.learning, 2000),
            "supervisor_comment": await reveal_text(
                cipher, row.tenant_id, "logbook_entries.supervisor_comment", row.supervisor_comment, 500
            ),
        }
    )


async def review_out(row: EmployerReview, cipher: FieldCipher) -> EmployerReviewOut:
    return EmployerReviewOut.model_validate(
        {
            **values(row, EmployerReviewOut, "comments"),
            "comments": await reveal_text(cipher, row.tenant_id, "employer_reviews.comments", row.comments, 2000),
        }
    )


async def summary_out(row: LogbookSummary, cipher: FieldCipher) -> LogbookSummaryOut:
    return LogbookSummaryOut.model_validate(
        {
            **values(row, LogbookSummaryOut, "summary", "reasons", "ai_generated"),
            "ai_generated": True,
            "summary": await reveal_text(cipher, row.tenant_id, "logbook_summaries.summary", row.summary, 2000),
            "reasons": await reveal_reasons(cipher, row.tenant_id, "logbook_summaries.reasons", row.reasons),
        }
    )
