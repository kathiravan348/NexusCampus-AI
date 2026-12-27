"""M02 rules shared by the read and write routes, equal to the mock (`handlers/m02Store.ts`, `context.ts`)."""

from datetime import UTC, datetime
from typing import Any

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized, Resource
from nexus.core.school_day import assignment_day
from nexus.modules.m02.keycloak_admin import KeycloakAdmin
from nexus.modules.m02.schemas import (
    PersonOut,
    RoleOut,
    RoleProfileOut,
    ScopeIn,
    SessionOut,
    StaffProfileIn,
    UserOut,
)

READ_RESTRICTED = "m02.person.read_restricted"
#: Admin-capable = may manage roles; nobody may drop their own last one (mock `ADMIN_PERMISSION`).
ADMIN_PERMISSION = "m02.role.manage"

PEOPLE_SELECT = (
    "SELECT id, tenant_id, legal_name, preferred_name, date_of_birth, is_minor, email, phone, "
    "preferred_locale, retention_state, created_at, updated_at FROM people"
)
USERS_SELECT = (
    "SELECT id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only, last_sign_in_at, "
    "created_at, updated_at FROM users"
)
USER_BY_ID = (
    "SELECT id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only, last_sign_in_at, "
    "created_at, updated_at FROM users WHERE id = :id"
)
SESSION_BY_ID = (
    "SELECT id, tenant_id, user_id, device_id, device_label, auth_method, mfa_verified, ip_address, "
    "created_at, last_seen_at, expires_at, revoked_at FROM sessions WHERE id = :id"
)
#: For a query on `users`: the account holds, now or later, a role that staff hold (see `is_staff_role`).
HOLDS_STAFF_ROLE = (
    "EXISTS (SELECT 1 FROM role_assignments ra JOIN roles r ON r.id = ra.role_id WHERE ra.user_id = users.id "  # noqa: S608
    f"AND (ra.effective_to IS NULL OR ra.effective_to >= {assignment_day('ra')}) "
    "AND r.allowed_scope_kinds <> ARRAY['own']::varchar[])"
)
#: For a query on `users`: no staff profile, now or later, on the date of its institution (D103).
NO_STAFF_PROFILE = (
    "NOT EXISTS (SELECT 1 FROM role_profiles p JOIN institutions i ON i.id = p.institution_id "
    "WHERE p.person_id = users.person_id AND p.kind = 'staff' "
    "AND (p.effective_to IS NULL OR p.effective_to >= (now() AT TIME ZONE i.time_zone)::date))"
)
EXISTS_BY_ID = {
    "groups": "SELECT 1 FROM groups WHERE id = :id",
    "institutions": "SELECT 1 FROM institutions WHERE id = :id",
    "campuses": "SELECT 1 FROM campuses WHERE id = :id",
    "class_groups": "SELECT 1 FROM class_groups WHERE id = :id",
}
SESSIONS_SELECT = (
    "SELECT id, tenant_id, user_id, device_id, device_label, auth_method, mfa_verified, ip_address, "
    "created_at, last_seen_at, expires_at, revoked_at FROM sessions"
)


def keycloak_admin(request: Request) -> KeycloakAdmin:
    admin: KeycloakAdmin = request.app.state.keycloak_admin
    return admin


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def invalid(path: str, message: str) -> ApiError:
    return ApiError(400, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message=message)])


def conflict(path: str, message: str) -> ApiError:
    return ApiError(409, "conflict", message, [ApiErrorDetail(path=path, message=message)])


async def family_of(db: AsyncSession, person_id: str) -> set[str]:
    """The viewer and the learners they are guardian of."""
    rows = await db.execute(
        text("SELECT learner_person_id FROM current_guardians WHERE guardian_person_id = :p"), {"p": person_id}
    )
    return {person_id, *rows.scalars()}


def mask(person: dict[str, Any], open_to: set[str]) -> PersonOut:
    """G-6: a minor's date of birth, phone and email are hidden unless family, or restricted access at the place."""
    if person["is_minor"] and person["id"] not in open_to:
        person = {**person, "date_of_birth": None, "phone": None, "email": None}
    return PersonOut.model_validate(person)


async def role_out(db: AsyncSession, role_id: str) -> RoleOut | None:
    row = (
        (
            await db.execute(
                text(
                    "SELECT id, tenant_id, name, system, allowed_scope_kinds, created_at, updated_at "
                    "FROM roles "
                    "WHERE id = :id"
                ),
                {"id": role_id},
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        return None
    perms = await db.execute(
        text("SELECT permission_code FROM role_permissions WHERE role_id = :id ORDER BY permission_code"),
        {"id": role_id},
    )
    return RoleOut.model_validate({**row, "permissions": list(perms.scalars())})


async def user_out(db: AsyncSession, user_id: str) -> UserOut | None:
    row = (await db.execute(text(USER_BY_ID), {"id": user_id})).mappings().first()
    return UserOut.model_validate(dict(row)) if row else None


async def session_out(db: AsyncSession, session_id: str) -> SessionOut | None:
    row = (await db.execute(text(SESSION_BY_ID), {"id": session_id})).mappings().first()
    return SessionOut.model_validate(dict(row)) if row else None


async def assert_scope(db: AsyncSession, allowed: list[str], scope: ScopeIn) -> None:
    """The scope kind must be allowed by the role and its target must exist in this tenant (RLS)."""
    if scope.kind not in allowed:
        raise invalid("scope.kind", f"This role cannot be given in a {scope.kind} scope")
    table = {"group": "groups", "institution": "institutions", "campus": "campuses", "class": "class_groups"}.get(
        scope.kind
    )
    if scope.kind == "department":  # departments have no records yet, so none can be named
        raise invalid("scope.targetId", "Unknown scope target")
    if table is not None:
        exists = (await db.execute(text(EXISTS_BY_ID[table]), {"id": scope.target_id})).first()
        if not exists:
            raise invalid("scope.targetId", "Unknown scope target")


def is_staff_role(role: RoleOut) -> bool:
    """Staff roles are given at a place; a guardian's or learner's role covers only their own records."""
    return any(kind != "own" for kind in role.allowed_scope_kinds)


async def holds_staff_role(db: AsyncSession, user_id: str) -> bool:
    sql = f"SELECT 1 FROM users WHERE id = :id AND {HOLDS_STAFF_ROLE}"  # noqa: S608
    return (await db.execute(text(sql), {"id": user_id})).first() is not None


async def staff_place(auth: Authorized, place: StaffProfileIn, path: str = "") -> None:
    """404 unless the caller may invite people at this institution or campus; 400 for a campus of another one."""
    db = auth.ctx.db
    institution = (
        await db.execute(text("SELECT id, group_id FROM institutions WHERE id = :id"), {"id": place.institution_id})
    ).first()
    if institution is None:
        raise not_found()
    at = Resource(group_id=institution.group_id, institution_id=institution.id, campus_id=place.campus_id)
    if not auth.grants.allows("m02.user.invite", at):
        raise not_found()
    if place.campus_id is not None:
        campus = (
            await db.execute(text("SELECT institution_id FROM campuses WHERE id = :id"), {"id": place.campus_id})
        ).first()
        if campus is None:
            raise not_found()
        if campus.institution_id != institution.id:
            raise invalid(f"{path}campusId", "This campus belongs to another institution")


async def add_staff_profile(auth: Authorized, person_id: str, place: StaffProfileIn) -> RoleProfileOut:
    """One staff profile per institution at a time; a suspended one still counts, so it cannot be replaced here."""
    db = auth.ctx.db
    # The person's row is locked first: two requests at once cannot both add a profile.
    await db.execute(text("SELECT 1 FROM people WHERE id = :p FOR UPDATE"), {"p": person_id})
    current = await db.execute(
        text(
            "SELECT 1 FROM role_profiles WHERE person_id = :p AND institution_id = :i AND kind = 'staff' "
            "AND (effective_to IS NULL OR effective_to >= :from_)"
        ),
        {"p": person_id, "i": place.institution_id, "from_": place.effective_from},
    )
    if current.first():
        raise conflict("institutionId", "This person already has a staff profile here")
    now = datetime.now(UTC)
    row: dict[str, Any] = {
        "id": new_id("rp"),
        "tenant_id": auth.ctx.tenant.tenant_id,
        "person_id": person_id,
        "institution_id": place.institution_id,
        "campus_id": place.campus_id,
        "kind": "staff",
        "academic_year_id": None,
        "effective_from": place.effective_from,
        "effective_to": None,
        "status": "active",
        "created_at": now,
        "updated_at": now,
    }
    await db.execute(
        text(
            "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, campus_id, kind, "
            "academic_year_id, effective_from, effective_to, status, created_at, updated_at) VALUES (:id, "
            ":tenant_id, :person_id, :institution_id, :campus_id, :kind, :academic_year_id, :effective_from, "
            ":effective_to, :status, :created_at, :updated_at)"
        ),
        row,
    )
    fields = ["institutionId", "campusId", "effectiveFrom"]
    await audit(auth, "m02.staffProfile.created", "roleProfile", row["id"], fields)
    return RoleProfileOut.model_validate(row)


async def keeps_admin(db: AsyncSession, user_id: str, except_assignment_id: str) -> bool:
    row = (
        await db.execute(
            text(
                "SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id "
                "WHERE ra.user_id = :u AND ra.id <> :a AND rp.permission_code = :p LIMIT 1"
            ),
            {"u": user_id, "a": except_assignment_id, "p": ADMIN_PERMISSION},
        )
    ).first()
    return row is not None


async def audit(auth: Authorized, action: str, target_type: str, target_id: str, fields: list[str]) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=action,
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type=target_type,
            target_id=target_id,
            changes=changes(*fields),
        ),
    )
