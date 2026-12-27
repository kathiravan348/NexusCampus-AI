"""Permissions (M02, V-1): the catalogue, a user's active grants, and the `require` guard every endpoint uses.

A grant is a permission held through a role assignment that is in force today (`effective_from ≤ today ≤
effective_to`, D25), in one scope (group → institution → campus → department → class, or `own`). `require`
checks the module switch first (`403 module_disabled`), then that the user holds the permission in **some**
scope (`403 forbidden`); services narrow results to the scopes with `Grants.allows` / `Grants.scopes`.

Provider staff never hold standing access (ARCHITECTURE §10): a request carrying a grant credential
(`Authorization: Bearer ngc1.…`, M83 `grant_auth`) is let in only while its grant is active, for the grant's
modules, read-only when the grant is `read`; it then holds every **non-sensitive** permission of those modules
across the whole tenant. Sensitive permissions (restricted person data, data requests, grant approval) are never
reachable on a grant.
"""

from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Literal

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core import idempotency
from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import EXTENSION_HEADER, RequestContext, session_context
from nexus.core.school_day import assignment_day
from nexus.modules.m75.tokens import client_context, token_of
from nexus.modules.m76.narrow import extension_places
from nexus.modules.m83.grant_auth import credential_of, provider_context

ScopeKind = Literal["group", "institution", "campus", "department", "class", "own"]


@dataclass(frozen=True)
class PermissionDef:
    code: str
    sensitive: bool
    description_key: str

    @property
    def module_id(self) -> str:
        return self.code[:3].upper()


def _p(code: str, key: str, sensitive: bool = False) -> PermissionDef:
    return PermissionDef(code, sensitive, key)


#: The catalogue exported with the demo fixtures (a parity test checks code, flag and key).
CATALOGUE: tuple[PermissionDef, ...] = (
    _p("m01.institution.read", "m01.permission.institutionRead"),
    _p("m01.institution.manage", "m01.permission.institutionManage"),
    _p("m01.calendar.manage", "m01.permission.calendarManage"),
    _p("m02.user.read", "m02.permission.userRead"),
    _p("m02.user.invite", "m02.permission.userInvite"),
    _p("m02.role.manage", "m02.permission.roleManage"),
    _p("m02.person.read_restricted", "m02.permission.personReadRestricted", True),
    _p("m02.sso.manage", "m02.permission.ssoManage"),
    _p("m03.theme.manage", "m03.permission.themeManage"),
    _p("m04.text.manage", "m04.permission.textManage"),
    _p("m05.plan.read", "m05.permission.planRead"),
    _p("m05.module.manage", "m05.permission.moduleManage"),
    _p("m06.audit.read", "m06.permission.auditRead"),
    _p("m06.consent.manage", "m06.permission.consentManage"),
    _p("m06.request.manage", "m06.permission.requestManage", True),
    _p("m07.template.manage", "m07.permission.templateManage"),
    _p("m07.notification.send", "m07.permission.notificationSend"),
    _p("m07.preference.manage", "m07.permission.preferenceManage"),
    _p("m10.device.read", "m10.permission.deviceRead"),
    _p("m10.device.wipe", "m10.permission.deviceWipe"),
    _p("m11.assist.use", "m11.permission.assistUse"),
    _p("m11.settings.manage", "m11.permission.settingsManage"),
    _p("m83.vault.read", "m83.permission.vaultRead"),
    _p("m83.grant.approve", "m83.permission.grantApprove", True),
    _p("m08.config.read", "m08.permission.configRead"),
    _p("m08.config.manage", "m08.permission.configManage"),
    _p("m13.learner.read", "m13.permission.learnerRead"),
    _p("m13.learner.read_restricted", "m13.permission.learnerReadRestricted", True),
    _p("m13.learner.manage", "m13.permission.learnerManage"),
    _p("m14.family.read", "m14.permission.familyRead"),
    _p("m14.family.read_restricted", "m14.permission.familyReadRestricted", True),
    _p("m14.family.manage", "m14.permission.familyManage"),
    _p("m15.structure.read", "m15.permission.structureRead"),
    _p("m15.structure.manage", "m15.permission.structureManage"),
    _p("m09.import.read", "m09.permission.importRead"),
    _p("m09.import.manage", "m09.permission.importManage"),
    _p("m12.admissions.read", "m12.permission.admissionsRead"),
    _p("m12.admissions.manage", "m12.permission.admissionsManage"),
    _p("m16.timetable.read", "m16.permission.timetableRead"),
    _p("m16.timetable.manage", "m16.permission.timetableManage"),
    _p("m17.attendance.read", "m17.permission.attendanceRead"),
    _p("m17.attendance.mark", "m17.permission.attendanceMark", True),
    _p("m17.leave.decide", "m17.permission.leaveDecide", True),
    _p("m18.fees.read", "m18.permission.feesRead", True),
    _p("m18.fees.manage", "m18.permission.feesManage", True),
    _p("m19.accounts.read", "m19.permission.accountsRead"),
    _p("m19.accounts.manage", "m19.permission.accountsManage", True),
    _p("m20.marks.read", "m20.permission.marksRead", True),
    _p("m20.marks.enter", "m20.permission.marksEnter", True),
    _p("m21.exams.read", "m21.permission.examsRead", True),
    _p("m21.exams.manage", "m21.permission.examsManage", True),
    _p("m22.reports.read", "m22.permission.reportsRead", True),
    _p("m22.reports.publish", "m22.permission.reportsPublish", True),
    _p("m23.documents.read", "m23.permission.documentsRead", True),
    _p("m23.documents.issue", "m23.permission.documentsIssue", True),
    _p("m24.messages.read", "m24.permission.messagesRead", True),
    _p("m24.messages.send", "m24.permission.messagesSend", True),
    _p("m24.notices.read", "m24.permission.noticesRead"),
    _p("m24.notices.publish", "m24.permission.noticesPublish"),
    _p("m24.meetings.read", "m24.permission.meetingsRead", True),
    _p("m24.meetings.manage", "m24.permission.meetingsManage", True),
    _p("m28.dashboards.read", "m28.permission.dashboardsRead"),
    _p("m86.rollover.read", "m86.permission.rolloverRead"),
    _p("m86.rollover.manage", "m86.permission.rolloverManage"),
    # Stage 4 (NEX-280, D96)
    _p("m29.curriculum.read", "m29.permission.curriculumRead"),
    _p("m29.curriculum.manage", "m29.permission.curriculumManage"),
    _p("m29.lessonplan.write", "m29.permission.lessonplanWrite"),
    _p("m29.lessonplan.review", "m29.permission.lessonplanReview"),
    _p("m30.course.read", "m30.permission.courseRead"),
    _p("m30.course.manage", "m30.permission.courseManage"),
    _p("m30.discussion.moderate", "m30.permission.discussionModerate"),
    _p("m31.content.read", "m31.permission.contentRead"),
    _p("m31.content.manage", "m31.permission.contentManage"),
    _p("m31.content.publish", "m31.permission.contentPublish"),
    _p("m32.assignment.read", "m32.permission.assignmentRead"),
    _p("m32.assignment.manage", "m32.permission.assignmentManage"),
    _p("m32.submission.mark", "m32.permission.submissionMark", True),
    _p("m33.test.read", "m33.permission.testRead"),
    _p("m33.test.manage", "m33.permission.testManage"),
    _p("m33.bank.manage", "m33.permission.bankManage"),
    _p("m33.response.mark", "m33.permission.responseMark", True),
    _p("m34.proctoring.manage", "m34.permission.proctoringManage"),
    _p("m34.flag.review", "m34.permission.flagReview", True),
    _p("m35.tutor.manage", "m35.permission.tutorManage"),
    _p("m35.mastery.read", "m35.permission.masteryRead", True),
    _p("m35.transcript.read", "m35.permission.transcriptRead", True),
    _p("m36.live.read", "m36.permission.liveRead"),
    _p("m36.live.host", "m36.permission.liveHost"),
    _p("m37.diary.read", "m37.permission.diaryRead", True),
    _p("m37.diary.record", "m37.permission.diaryRecord", True),
    _p("m37.pickup.check", "m37.permission.pickupCheck", True),
    _p("m38.plan.read", "m38.permission.planRead", True),
    _p("m38.plan.manage", "m38.permission.planManage", True),
    _p("m39.library.read", "m39.permission.libraryRead"),
    _p("m39.catalogue.manage", "m39.permission.catalogueManage"),
    _p("m39.circulation.manage", "m39.permission.circulationManage"),
    _p("m40.series.read", "m40.permission.seriesRead"),
    _p("m40.series.manage", "m40.permission.seriesManage"),
    _p("m40.doubt.answer", "m40.permission.doubtAnswer"),
    _p("m41.course.read", "m41.permission.courseRead"),
    _p("m41.course.manage", "m41.permission.courseManage"),
    _p("m41.booking.manage", "m41.permission.bookingManage"),
    _p("m42.registration.read", "m42.permission.registrationRead"),
    _p("m42.registration.decide", "m42.permission.registrationDecide"),
    _p("m42.audit.read", "m42.permission.auditRead", True),
    _p("m43.store.read", "m43.permission.storeRead"),
    _p("m43.store.manage", "m43.permission.storeManage"),
    _p("m43.order.read", "m43.permission.orderRead", True),
    _p("m44.survey.read", "m44.permission.surveyRead"),
    _p("m44.survey.manage", "m44.permission.surveyManage"),
    _p("m44.results.read", "m44.permission.resultsRead", True),
    _p("m45.credential.read", "m45.permission.credentialRead"),
    _p("m45.credential.issue", "m45.permission.credentialIssue", True),
    _p("m46.risk.read", "m46.permission.riskRead", True),
    _p("m46.intervention.manage", "m46.permission.interventionManage", True),
    _p("m91.media.read", "m91.permission.mediaRead"),
    _p("m91.media.manage", "m91.permission.mediaManage"),
    _p("m91.portfolio.read", "m91.permission.portfolioRead"),
    _p("m47.staff.read", "m47.permission.staffRead", True),
    _p("m47.staff.manage", "m47.permission.staffManage", True),
    _p("m47.recruitment.read", "m47.permission.recruitmentRead", True),
    _p("m47.recruitment.manage", "m47.permission.recruitmentManage", True),
    _p("m47.screening.decide", "m47.permission.screeningDecide", True),
    _p("m48.payroll.read", "m48.permission.payrollRead", True),
    _p("m48.payroll.run", "m48.permission.payrollRun", True),
    _p("m48.payslip.read", "m48.permission.payslipRead", True),
    _p("m48.filing.manage", "m48.permission.filingManage", True),
    _p("m49.attendance.read", "m49.permission.attendanceRead"),
    _p("m49.attendance.clock", "m49.permission.attendanceClock"),
    _p("m49.leave.request", "m49.permission.leaveRequest", True),
    _p("m49.leave.approve", "m49.permission.leaveApprove", True),
    _p("m49.policy.manage", "m49.permission.policyManage"),
    _p("m50.appraisal.read", "m50.permission.appraisalRead", True),
    _p("m50.appraisal.manage", "m50.permission.appraisalManage", True),
    _p("m50.observation.record", "m50.permission.observationRecord", True),
    _p("m50.pd.read", "m50.permission.pdRead"),
    _p("m51.cover.read", "m51.permission.coverRead"),
    _p("m51.cover.manage", "m51.permission.coverManage"),
    _p("m57.inventory.read", "m57.permission.inventoryRead"),
    _p("m57.inventory.manage", "m57.permission.inventoryManage"),
    _p("m57.stockcount.record", "m57.permission.stockcountRecord"),
    _p("m58.procurement.read", "m58.permission.procurementRead"),
    _p("m58.requisition.create", "m58.permission.requisitionCreate"),
    _p("m58.procurement.manage", "m58.permission.procurementManage"),
    _p("m58.invoice.match", "m58.permission.invoiceMatch"),
    _p("m59.booking.read", "m59.permission.bookingRead"),
    _p("m59.booking.create", "m59.permission.bookingCreate"),
    _p("m59.ticket.create", "m59.permission.ticketCreate"),
    _p("m59.facility.manage", "m59.permission.facilityManage"),
    _p("m63.ticket.read", "m63.permission.ticketRead", True),
    _p("m63.ticket.create", "m63.permission.ticketCreate", True),
    _p("m63.ticket.manage", "m63.permission.ticketManage", True),
    _p("m71.research.read", "m71.permission.researchRead"),
    _p("m71.research.manage", "m71.permission.researchManage"),
    _p("m71.ethics.decide", "m71.permission.ethicsDecide"),
    _p("m72.accreditation.read", "m72.permission.accreditationRead"),
    _p("m72.accreditation.manage", "m72.permission.accreditationManage"),
    _p("m87.aid.read", "m87.permission.aidRead", True),
    _p("m87.application.submit", "m87.permission.applicationSubmit", True),
    _p("m87.aid.manage", "m87.permission.aidManage", True),
    _p("m88.archive.read", "m88.permission.archiveRead", True),
    _p("m88.archive.manage", "m88.permission.archiveManage", True),
    _p("m88.return.manage", "m88.permission.returnManage"),
    _p("m89.lab.read", "m89.permission.labRead"),
    _p("m89.lab.record", "m89.permission.labRecord"),
    _p("m89.signoff.record", "m89.permission.signoffRecord"),
    _p("m89.lab.manage", "m89.permission.labManage"),
    _p("m90.governance.read", "m90.permission.governanceRead"),
    _p("m90.governance.manage", "m90.permission.governanceManage"),
    _p("m90.policy.read", "m90.permission.policyRead"),
    _p("m90.policy.acknowledge", "m90.permission.policyAcknowledge"),
    _p("m90.policy.manage", "m90.permission.policyManage"),
    # Stage 6 (NEX-606, D208)
    _p("m52.transport.read", "m52.permission.transportRead"),
    _p("m52.transport.manage", "m52.permission.transportManage"),
    _p("m52.boarding.record", "m52.permission.boardingRecord", True),
    _p("m52.attendance.take", "m52.permission.attendanceTake", True),
    _p("m52.leader.mark", "m52.permission.leaderMark", True),
    _p("m53.hostel.read", "m53.permission.hostelRead"),
    _p("m53.hostel.manage", "m53.permission.hostelManage"),
    _p("m53.rollcall.record", "m53.permission.rollcallRecord"),
    _p("m53.outpass.request", "m53.permission.outpassRequest"),
    _p("m53.outpass.approve", "m53.permission.outpassApprove"),
    _p("m54.menu.read", "m54.permission.menuRead"),
    _p("m54.menu.manage", "m54.permission.menuManage"),
    _p("m54.preorder.create", "m54.permission.preorderCreate"),
    _p("m54.pos.sell", "m54.permission.posSell"),
    _p("m55.store.read", "m55.permission.storeRead"),
    _p("m55.store.manage", "m55.permission.storeManage"),
    _p("m55.order.create", "m55.permission.orderCreate"),
    _p("m55.pos.sell", "m55.permission.posSell"),
    _p("m56.wallet.read", "m56.permission.walletRead", True),
    _p("m56.wallet.topup", "m56.permission.walletTopup", True),
    _p("m56.wallet.manage", "m56.permission.walletManage", True),
    _p("m56.limit.set", "m56.permission.limitSet", True),
    _p("m60.visitor.read", "m60.permission.visitorRead"),
    _p("m60.visitor.manage", "m60.permission.visitorManage"),
    _p("m60.gate.record", "m60.permission.gateRecord", True),
    _p("m60.pickup.verify", "m60.permission.pickupVerify", True),
    _p("m61.health.read", "m61.permission.healthRead", True),
    _p("m61.health.record", "m61.permission.healthRecord", True),
    _p("m61.medication.administer", "m61.permission.medicationAdminister", True),
    _p("m62.behaviour.read", "m62.permission.behaviourRead", True),
    _p("m62.behaviour.record", "m62.permission.behaviourRecord", True),
    _p("m62.counselling.manage", "m62.permission.counsellingManage", True),
    _p("m62.safeguarding.manage", "m62.permission.safeguardingManage", True),
    _p("m64.events.read", "m64.permission.eventsRead"),
    _p("m64.events.manage", "m64.permission.eventsManage"),
    _p("m64.registration.create", "m64.permission.registrationCreate"),
    _p("m64.housepoints.award", "m64.permission.housepointsAward"),
    _p("m65.sports.read", "m65.permission.sportsRead"),
    _p("m65.sports.manage", "m65.permission.sportsManage"),
    _p("m65.fitness.record", "m65.permission.fitnessRecord", True),
    _p("m66.trips.read", "m66.permission.tripsRead"),
    _p("m66.trips.manage", "m66.permission.tripsManage"),
    _p("m66.consent.give", "m66.permission.consentGive", True),
    _p("m66.rollcall.record", "m66.permission.rollcallRecord", True),
    _p("m67.placement.read", "m67.permission.placementRead"),
    _p("m67.placement.manage", "m67.permission.placementManage"),
    _p("m67.application.submit", "m67.permission.applicationSubmit"),
    _p("m67.match.decide", "m67.permission.matchDecide"),
    _p("m68.internship.read", "m68.permission.internshipRead"),
    _p("m68.internship.manage", "m68.permission.internshipManage"),
    _p("m68.logbook.write", "m68.permission.logbookWrite"),
    _p("m68.logbook.approve", "m68.permission.logbookApprove"),
    _p("m69.international.read", "m69.permission.internationalRead", True),
    _p("m69.international.manage", "m69.permission.internationalManage", True),
    _p("m69.transfer.decide", "m69.permission.transferDecide"),
    _p("m70.alumni.read", "m70.permission.alumniRead", True),
    _p("m70.alumni.manage", "m70.permission.alumniManage", True),
    _p("m70.donation.manage", "m70.permission.donationManage", True),
    _p("m85.emergency.read", "m85.permission.emergencyRead"),
    _p("m85.emergency.manage", "m85.permission.emergencyManage"),
    _p("m85.muster.record", "m85.permission.musterRecord", True),
    _p("m85.broadcast.send", "m85.permission.broadcastSend"),
    # Stage 7 (NEX-685, D284)
    _p("m73.group.read", "m73.permission.groupRead"),
    _p("m73.catalogue.manage", "m73.permission.catalogueManage"),
    _p("m73.settings.manage", "m73.permission.settingsManage"),
    _p("m73.franchise.manage", "m73.permission.franchiseManage", True),
    _p("m73.comparison.decide", "m73.permission.comparisonDecide"),
    _p("m74.reports.read", "m74.permission.reportsRead"),
    _p("m74.reports.manage", "m74.permission.reportsManage"),
    _p("m74.reports.run", "m74.permission.reportsRun"),
    _p("m74.reports.export", "m74.permission.reportsExport", True),
    _p("m74.schedules.manage", "m74.permission.schedulesManage", True),
    _p("m74.dashboards.manage", "m74.permission.dashboardsManage"),
    _p("m75.integrations.read", "m75.permission.integrationsRead"),
    _p("m75.integrations.manage", "m75.permission.integrationsManage", True),
    _p("m75.apiclients.manage", "m75.permission.apiclientsManage", True),
    _p("m75.webhooks.manage", "m75.permission.webhooksManage", True),
    _p("m76.marketplace.read", "m76.permission.marketplaceRead"),
    _p("m76.extensions.install", "m76.permission.extensionsInstall", True),
    _p("m76.extensions.approve", "m76.permission.extensionsApprove", True),
    _p("m77.apps.read", "m77.permission.appsRead"),
    _p("m77.apps.manage", "m77.permission.appsManage"),
    _p("m77.releases.submit", "m77.permission.releasesSubmit", True),
    _p("m78.website.read", "m78.permission.websiteRead"),
    _p("m78.website.manage", "m78.permission.websiteManage"),
    _p("m78.pages.publish", "m78.permission.pagesPublish", True),
    _p("m79.edge.read", "m79.permission.edgeRead"),
    _p("m79.edge.manage", "m79.permission.edgeManage", True),
    _p("m79.enrolment.decide", "m79.permission.enrolmentDecide", True),
    _p("m79.conflicts.resolve", "m79.permission.conflictsResolve", True),
    _p("m80.devices.read", "m80.permission.devicesRead"),
    _p("m80.devices.manage", "m80.permission.devicesManage", True),
    _p("m80.access.read", "m80.permission.accessRead", True),
    _p("m80.reader.supervise", "m80.permission.readerSupervise", True),
    _p("m80.energy.decide", "m80.permission.energyDecide"),
    _p("m81.sustainability.read", "m81.permission.sustainabilityRead"),
    _p("m81.sustainability.manage", "m81.permission.sustainabilityManage"),
    _p("m81.reports.approve", "m81.permission.reportsApprove"),
    _p("m82.trust.read", "m82.permission.trustRead"),
    _p("m82.residency.read", "m82.permission.residencyRead", True),
    _p("m92.cameras.read", "m92.permission.camerasRead", True),
    _p("m92.cameras.manage", "m92.permission.camerasManage", True),
    _p("m92.viewers.manage", "m92.permission.viewersManage", True),
    _p("m92.viewings.read", "m92.permission.viewingsRead", True),
)
CODES = frozenset(p.code for p in CATALOGUE)


def may_be_handed_on(item: PermissionDef) -> bool:
    """What an API client may ever hold (D270): nothing sensitive, no power over integrations or access itself."""
    return not item.sensitive and item.module_id != "M75" and (item.module_id != "M02" or item.code.endswith(".read"))


CLIENT_CODES = frozenset(p.code for p in CATALOGUE if may_be_handed_on(p))


@dataclass(frozen=True)
class Scope:
    kind: ScopeKind
    target_id: str | None


@dataclass(frozen=True)
class Resource:
    """Where a record sits; fields left None are unknown/not applicable."""

    group_id: str | None = None
    institution_id: str | None = None
    campus_id: str | None = None
    department_id: str | None = None
    class_id: str | None = None
    #: The user the record belongs to (for `own` scope).
    owner_user_id: str | None = None


@dataclass(frozen=True)
class Grants:
    user_id: str
    by_permission: dict[str, tuple[Scope, ...]] = field(default_factory=dict)

    @property
    def permissions(self) -> list[str]:
        return sorted(self.by_permission)

    def has(self, permission: str) -> bool:
        return permission in self.by_permission

    def scopes(self, permission: str) -> tuple[Scope, ...]:
        return self.by_permission.get(permission, ())

    def allows(self, permission: str, resource: Resource) -> bool:
        """True when one of the user's scopes for `permission` contains `resource`."""
        for s in self.scopes(permission):
            target = {
                "group": resource.group_id,
                "institution": resource.institution_id,
                "campus": resource.campus_id,
                "department": resource.department_id,
                "class": resource.class_id,
            }.get(s.kind)
            if s.kind == "own" and resource.owner_user_id == self.user_id:
                return True
            if s.kind != "own" and target is not None and target == s.target_id:
                return True
        return False


_IN_FORCE = text(
    "SELECT rp.permission_code, ra.scope_kind, ra.scope_target_id FROM role_assignments ra "  # noqa: S608
    "JOIN role_permissions rp ON rp.role_id = ra.role_id AND rp.tenant_id = ra.tenant_id "
    "CROSS JOIN LATERAL (SELECT COALESCE(CAST(:d AS date), "
    f"{assignment_day('ra', 'COALESCE(CAST(:at AS timestamptz), now())')}) AS today) day "
    "WHERE ra.user_id = :u AND ra.effective_from <= day.today "
    "AND (ra.effective_to IS NULL OR ra.effective_to >= day.today)"
)


async def load_grants(
    db: AsyncSession, user_id: str, today: date | None = None, *, at: datetime | None = None
) -> Grants:
    """Permissions of the user's assignments in force, with their scopes (RLS: own tenant): on `today`, else on the day
    it is now (or `at`) where each assignment was given (D352)."""
    rows = (await db.execute(_IN_FORCE, {"u": user_id, "d": today, "at": at})).all()
    collected: dict[str, list[Scope]] = {}
    for code, kind, target in rows:
        scopes = collected.setdefault(code, [])
        scope = Scope(kind, target)
        if scope not in scopes:
            scopes.append(scope)
    return Grants(user_id=user_id, by_permission={k: tuple(v) for k, v in collected.items()})


async def provider_grants(db: AsyncSession, staff_ref: str, modules: tuple[str, ...]) -> Grants:
    """What a provider grant holds: non-sensitive permissions of its modules, tenant-wide (RLS: own tenant)."""
    rows = await db.execute(
        text(
            "SELECT 'group', id FROM groups UNION ALL SELECT 'institution', id FROM institutions "
            "UNION ALL SELECT 'campus', id FROM campuses"
        )
    )
    scopes = tuple(Scope(kind, target) for kind, target in rows.all())
    allowed = {p.code: scopes for p in CATALOGUE if p.module_id in modules and not p.sensitive}
    return Grants(user_id=staff_ref, by_permission=allowed)


def client_grants(client: str, held: list[dict[str, Any]]) -> Grants:
    """The rights an API client was given, at the places its maker held them; one that is closed by now is dropped."""
    collected: dict[str, list[Scope]] = {}
    for item in held:
        if item["code"] in CLIENT_CODES:
            collected.setdefault(item["code"], []).append(Scope(item["kind"], item["targetId"]))
    return Grants(user_id=client, by_permission={code: tuple(places) for code, places in collected.items()})


@dataclass(frozen=True)
class Authorized:
    """What a guarded endpoint receives: the request context plus the caller's grants."""

    ctx: RequestContext
    grants: Grants


def require(
    permission: str | None,
    module: str,
    *,
    any_of: tuple[str, ...] = (),
    people_only: bool = False,
    replay_from_handler: bool = False,
) -> Callable[..., AsyncIterator[Authorized]]:
    """Guard for an endpoint of `module`; `permission=None` = any signed-in user of an entitled tenant.

    An API client (M75) is refused unless it holds `permission`, or one of `any_of` where the endpoint itself decides
    what a person sees. `any_of` changes nothing for people; `people_only` closes an endpoint to every client."""
    named = (permission,) if permission is not None else any_of
    wanted = () if people_only else tuple(code for code in named if code in CLIENT_CODES)
    if permission is not None and permission not in CODES:
        raise ValueError(f"unknown permission {permission!r}")
    if permission is not None and not permission.startswith(module.lower() + "."):
        raise ValueError(f"permission {permission!r} is not in module {module}")

    async def guard(request: Request) -> AsyncIterator[Authorized]:
        if credential_of(request) is not None:
            async with provider_context(request, module) as (ctx, grant):
                await ensure_module_enabled(ctx.db, ctx.tenant.tenant_id, module)
                grants = await provider_grants(ctx.db, ctx.user_id, grant.modules)
                if permission is not None and not grants.has(permission):
                    raise ApiError(403, "forbidden", "This access grant does not allow this.")
                yield Authorized(ctx=ctx, grants=grants)
            return
        if token_of(request) is not None:
            async with client_context(request) as (ctx, held):
                await ensure_module_enabled(ctx.db, ctx.tenant.tenant_id, module)
                grants = client_grants(ctx.user_id, held)
                if not any(grants.has(code) for code in wanted):
                    raise ApiError(403, "forbidden", "This API client does not have this right.")
                yield Authorized(ctx=ctx, grants=grants)
            return
        async with session_context(request, narrowed=True) as ctx:
            await ensure_module_enabled(ctx.db, ctx.tenant.tenant_id, module)
            grants = await load_grants(ctx.db, ctx.user_id)
            if EXTENSION_HEADER in request.headers:
                places = {code: tuple((s.kind, s.target_id) for s in own) for code, own in grants.by_permission.items()}
                left = await extension_places(request, ctx.db, ctx.tenant.tenant_id, places, wanted)
                grants = Grants(
                    user_id=ctx.user_id,
                    by_permission={
                        code: tuple(s for s in grants.scopes(code) if (s.kind, s.target_id) in kept)
                        for code, kept in left.items()
                    },
                )
            if permission is not None and not grants.has(permission):
                raise ApiError(403, "forbidden", "Your role does not allow this.")
            await idempotency.claim(
                ctx.db,
                request,
                ctx.tenant.tenant_id,
                ctx.user_id,
                module=module,
                replay_from_handler=replay_from_handler,
            )
            yield Authorized(ctx=ctx, grants=grants)

    guard.__nexus_guard__ = (permission, module)  # type: ignore[attr-defined]
    guard.__nexus_clients__ = wanted  # type: ignore[attr-defined]
    return guard


def client_rights_of(dependency: Any) -> tuple[str, ...]:
    """The rights with which an API client may use an endpoint; none = closed to clients."""
    value = getattr(dependency, "__nexus_clients__", ())
    return value if isinstance(value, tuple) else ()


def guard_of(dependency: Any) -> tuple[str | None, str] | None:
    """The `(permission, module)` a dependency enforces, if it is a `require` guard (route-walk test)."""
    value = getattr(dependency, "__nexus_guard__", None)
    return value if isinstance(value, tuple) else None
