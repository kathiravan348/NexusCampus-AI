"""M90 governance and policy lookups and visibility on top of the active tenant's RLS context (NEX-453, NEX-485)."""

from sqlalchemy import Select, and_, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m90.models import (
    GovernanceBody,
    GovernanceMeeting,
    GovernanceMinutes,
    Policy,
    PolicyAcknowledgement,
    PolicyVersion,
)

GOVERNANCE_READ = "m90.governance.read"
GOVERNANCE_MANAGE = "m90.governance.manage"
POLICY_READ = "m90.policy.read"
POLICY_ACKNOWLEDGE = "m90.policy.acknowledge"
POLICY_MANAGE = "m90.policy.manage"


def can_manage(auth: Authorized) -> bool:
    return auth.grants.has(GOVERNANCE_MANAGE)


def visible_minutes(auth: Authorized) -> Select[GovernanceMinutes]:
    """Readers see approved minutes only; managers also see drafts (the mock's `visibleMinutes`)."""
    statement = select(GovernanceMinutes)
    if not can_manage(auth):
        statement = statement.where(GovernanceMinutes.status == "approved")
    return statement


async def body(auth: Authorized, body_id: str) -> GovernanceBody:
    row = await auth.ctx.db.scalar(select(GovernanceBody).where(GovernanceBody.id == body_id))
    if row is None:
        raise not_found()
    return row


async def meeting(auth: Authorized, meeting_id: str) -> GovernanceMeeting:
    row = await auth.ctx.db.scalar(select(GovernanceMeeting).where(GovernanceMeeting.id == meeting_id))
    if row is None:
        raise not_found()
    return row


async def minutes(auth: Authorized, minutes_id: str, *, visible: bool = True) -> GovernanceMinutes:
    statement = visible_minutes(auth) if visible else select(GovernanceMinutes)
    row = await auth.ctx.db.scalar(statement.where(GovernanceMinutes.id == minutes_id))
    if row is None:
        raise not_found()
    return row


def can_manage_policy(auth: Authorized) -> bool:
    return auth.grants.has(POLICY_MANAGE)


def visible_policies(auth: Authorized) -> Select[Policy]:
    """Managers see every policy; others see active ones (the mock's `visiblePolicies`)."""
    statement = select(Policy)
    return statement if can_manage_policy(auth) else statement.where(Policy.active.is_(True))


def visible_versions(auth: Authorized) -> Select[PolicyVersion]:
    """Versions of visible policies; drafts for managers only (the mock's `visiblePolicyVersions`)."""
    policy_ids = visible_policies(auth).with_only_columns(Policy.id)
    statement = select(PolicyVersion).where(PolicyVersion.policy_id.in_(policy_ids.scalar_subquery()))
    return statement if can_manage_policy(auth) else statement.where(PolicyVersion.status != "draft")


def visible_acknowledgements(auth: Authorized) -> Select[PolicyAcknowledgement]:
    """Acknowledgements of visible versions; non-managers only their own (the mock's `isOwnAcknowledgement`)."""
    version_ids = visible_versions(auth).with_only_columns(PolicyVersion.id).scalar_subquery()
    statement = select(PolicyAcknowledgement).where(PolicyAcknowledgement.policy_version_id.in_(version_ids))
    if can_manage_policy(auth):
        return statement
    person = auth.ctx.person_id
    own_learners = select(Learner.id).where(Learner.person_id == person).scalar_subquery()
    own_profiles = select(RoleProfile.id).where(
        RoleProfile.person_id == person, RoleProfile.kind == PolicyAcknowledgement.subject_kind
    )
    return statement.where(
        or_(
            and_(PolicyAcknowledgement.subject_kind == "learner", PolicyAcknowledgement.learner_id.in_(own_learners)),
            and_(
                PolicyAcknowledgement.subject_kind != "learner",
                PolicyAcknowledgement.role_profile_id.in_(own_profiles.scalar_subquery()),
            ),
        )
    )


async def policy(auth: Authorized, policy_id: str) -> Policy:
    row = await auth.ctx.db.scalar(visible_policies(auth).where(Policy.id == policy_id))
    if row is None:
        raise not_found()
    return row


async def policy_version(auth: Authorized, version_id: str) -> PolicyVersion:
    row = await auth.ctx.db.scalar(visible_versions(auth).where(PolicyVersion.id == version_id))
    if row is None:
        raise not_found()
    return row
