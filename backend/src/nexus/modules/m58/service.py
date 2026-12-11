"""Tenant-scoped M58 requisition access and filter validation."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import not_found
from nexus.modules.m58.models import PurchaseRequisition

READ = "m58.procurement.read"
MANAGE = "m58.procurement.manage"


def requisitions(auth: Authorized) -> Select[PurchaseRequisition]:
    statement = select(PurchaseRequisition)
    if auth.grants.has(MANAGE):
        return statement
    own_staff_profiles = select(RoleProfile.id).where(
        RoleProfile.tenant_id == auth.ctx.tenant.tenant_id,
        RoleProfile.person_id == auth.ctx.person_id,
        RoleProfile.kind == "staff",
    )
    return statement.where(PurchaseRequisition.requested_by_staff_profile_id.in_(own_staff_profiles))


async def requisition(auth: Authorized, requisition_id: str) -> PurchaseRequisition:
    statement = requisitions(auth).where(PurchaseRequisition.id == requisition_id)
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def requisition_filter(auth: Authorized, value: str | None) -> str | None:
    requisition_id = (value or "").strip()
    if requisition_id:
        statement = select(PurchaseRequisition.id).where(PurchaseRequisition.id == requisition_id)
        if await auth.ctx.db.scalar(statement) is None:
            raise not_found()
    return requisition_id or None
