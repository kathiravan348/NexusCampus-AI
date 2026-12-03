"""Shared database rows and clients for the library API tests."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, delete, insert, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m39 import service
from nexus.modules.m39.models import CatalogueRecord, Hold, LibraryCopy, LibraryFine, Loan, ReadingRecommendation
from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1"
FROZEN = datetime(2026, 12, 2, 20, tzinfo=UTC)  # December 3 in Kolkata
ISSUED = datetime(2026, 11, 20, 10, tzinfo=UTC)
ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
MANAGER = "rp-ls-priya-staff"
STAFF = "rp-ls-arjun-staff"
CHILD = "rp-ls-rohan-learner"
OTHER = "rp-ls-ishaan-learner"
FOREIGN = "rp-rv-oliver-learner"
HISTORY = "m39-a-history"
DESK = "m39-b-desk"
DIGITAL = "m39-c-digital"
FOREIGN_RECORD = "m39-d-foreign"
TITLE = "Private M39 title"
REASON = "Private M39 reading reason"
MODELS = (CatalogueRecord, LibraryCopy, Loan, Hold, LibraryFine, ReadingRecommendation)


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    response = sign_in(client, kc, **(who or {}))
    assert response.status_code == 302 and client.cookies.get(CSRF_COOKIE), response.text


def post(client: TestClient, path: str, key: str | None, body: object = None) -> Any:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    if key is not None:
        headers["Idempotency-Key"] = key
    if isinstance(body, str):
        return client.post(API + path, content=body, headers={**headers, "Content-Type": "application/json"})
    return client.post(API + path, json=body, headers=headers)


def _seed_roles(conn: Connection) -> None:
    conn.execute(
        text("""
            INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) VALUES
              ('role-m39-reader', 'ten-ls', 'M39 reader', false, ARRAY['own']::varchar[]),
              ('role-m39-manager', 'ten-ls', 'M39 manager', false, ARRAY['own']::varchar[])
        """)
    )
    conn.execute(
        text("""
            INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES
              ('role-m39-reader', 'm39.library.read', 'ten-ls'),
              ('role-m39-manager', 'm39.library.read', 'ten-ls'),
              ('role-m39-manager', 'm39.circulation.manage', 'ten-ls')
        """)
    )
    conn.execute(
        text("""
            INSERT INTO role_assignments
              (id, tenant_id, user_id, role_id, scope_kind, effective_from, granted_by)
            SELECT 'ra-m39-' || id, tenant_id, id,
                   CASE WHEN email = :manager THEN 'role-m39-manager' ELSE 'role-m39-reader' END,
                   'own', '2025-01-01', 'usr-ls-priya'
            FROM users WHERE tenant_id = 'ten-ls' AND email IN (:manager, :staff, :guardian)
        """),
        {"manager": PRIYA["email"], "staff": ARJUN["email"], "guardian": SUNITA["email"]},
    )


def _seed_records(conn: Connection) -> None:
    institutions = {
        "ten-ls": conn.scalar(text("SELECT min(id) FROM institutions WHERE tenant_id = 'ten-ls'")),
        "ten-rv": conn.scalar(text("SELECT min(id) FROM institutions WHERE tenant_id = 'ten-rv'")),
    }
    for record, tenant in ((HISTORY, "ten-ls"), (DESK, "ten-ls"), (DIGITAL, "ten-ls"), (FOREIGN_RECORD, "ten-rv")):
        conn.execute(
            insert(CatalogueRecord).values(
                id=record,
                tenant_id=tenant,
                institution_id=institutions[tenant],
                kind="ebook" if record == DIGITAL else "book",
                title=TITLE,
                authors=["M39 Author"],
                isbn="9780140328721",
                language="en-IN",
                subjects=[],
                summary="",
                digital_access={"provider": "m39", "externalId": "book"} if record == DIGITAL else None,
                source="manual",
                created_at=ISSUED,
                updated_at=ISSUED,
            )
        )
    for suffix, record, status in (
        ("child", HISTORY, "on_loan"),
        ("overdue", HISTORY, "on_loan"),
        ("returned", HISTORY, "withdrawn"),
        ("staff", HISTORY, "on_loan"),
        ("foreign", FOREIGN_RECORD, "on_loan"),
        ("desk", DESK, "available"),
    ):
        tenant = "ten-rv" if suffix == "foreign" else "ten-ls"
        conn.execute(
            insert(LibraryCopy).values(
                id=f"m39-copy-{suffix}",
                tenant_id=tenant,
                record_id=record,
                status=status,
                barcode=f"M39-{suffix.upper()}",
            )
        )
    for suffix, borrower, status in (
        ("child", CHILD, "active"),
        ("overdue", CHILD, "overdue"),
        ("returned", CHILD, "returned"),
        ("staff", STAFF, "active"),
        ("foreign", FOREIGN, "active"),
    ):
        tenant = "ten-rv" if suffix == "foreign" else "ten-ls"
        loan = f"m39-loan-{suffix}"
        conn.execute(
            insert(Loan).values(
                id=loan,
                tenant_id=tenant,
                copy_id=f"m39-copy-{suffix}",
                borrower_profile_id=borrower,
                borrower_kind="staff" if borrower == STAFF else "learner",
                issued_at=ISSUED,
                issued_by_staff_profile_id="rp-rv-helen-staff" if suffix == "foreign" else MANAGER,
                due_on="2026-11-30",
                renewals=0,
                status=status,
                returned_at=ISSUED if status == "returned" else None,
                client_id=str(uuid4()),
            )
        )
        conn.execute(
            insert(LibraryFine).values(
                id=f"m39-fine-{suffix}",
                tenant_id=tenant,
                loan_id=loan,
                borrower_profile_id=borrower,
                reason="overdue",
                amount=100,
                currency="INR",
                status="open",
            )
        )
    for n, borrower in enumerate((CHILD, STAFF, FOREIGN), start=1):
        tenant, record = ("ten-rv", FOREIGN_RECORD) if borrower == FOREIGN else ("ten-ls", HISTORY)
        conn.execute(
            insert(Hold).values(
                id=f"m39-hold-{n}",
                tenant_id=tenant,
                record_id=record,
                borrower_profile_id=borrower,
                placed_at=ISSUED,
                position=n,
                status="cancelled",
            )
        )
        conn.execute(
            insert(ReadingRecommendation).values(
                id=f"m39-reading-{n}",
                tenant_id=tenant,
                record_id=record,
                borrower_profile_id=borrower,
                reason=REASON,
                tier="fast",
                ai_generated=True,
                created_at=ISSUED,
            )
        )


@pytest.fixture
def m39(test_db: DbUrls, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(service, "_now", lambda: FROZEN)
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            _seed_roles(conn)
            _seed_records(conn)
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(delete(ReadingRecommendation).where(ReadingRecommendation.id.like("m39-%")))
            conn.execute(delete(LibraryFine).where(LibraryFine.id.like("m39-%")))
            conn.execute(delete(Hold).where(Hold.record_id.like("m39-%")))
            conn.execute(delete(Loan).where(Loan.copy_id.like("m39-%")))
            conn.execute(delete(LibraryCopy).where(LibraryCopy.id.like("m39-%")))
            conn.execute(delete(CatalogueRecord).where(CatalogueRecord.id.like("m39-%")))
            conn.execute(text("DELETE FROM role_assignments WHERE id LIKE 'ra-m39-%'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id LIKE 'role-m39-%'"))
            conn.execute(text("DELETE FROM roles WHERE id LIKE 'role-m39-%'"))
        engine.dispose()
