"""Credentials use the real session, entitlements, paging, and tenant database."""

from collections.abc import Iterator
from datetime import UTC, date, datetime
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, column, create_engine, delete, insert, table, text

from nexus.modules.m13.models import Learner
from nexus.modules.m45 import service
from nexus.modules.m45.models import CredentialHidden, CredentialTemplate, CredentialVerification, IssuedCredential
from tests.db.m45 import seed_evidence
from tests.fake_keycloak import FakeKeycloak

ISSUED = datetime(2026, 12, 3, 18, tzinfo=UTC)
EXPIRY = datetime(2026, 12, 3, 19, tzinfo=UTC)
PATH = "/api/v1/issued-credentials"
TEMPLATES = "/api/v1/credential-templates"
HASH = "sha256$" + "a" * 64
SIGNATURE = "public-test-signature"


@pytest.fixture
def owner(request: pytest.FixtureRequest) -> Iterator[Engine]:
    engine = create_engine(request.getfixturevalue("test_db").owner_url)
    try:
        yield engine
    finally:
        engine.dispose()


def _identities(db: Connection) -> dict[str, str]:
    refs = {
        "tenant": "m45-test-tenant",
        "institution": "m45-test-institution",
        "learner_person": "m45-test-person-learner",
        "learner_profile": "m45-test-profile-learner",
        "staff_profile": "m45-test-profile-issuer",
    }
    db.execute(
        text("INSERT INTO tenants (id, name, type, region) VALUES (:tenant, 'M45 test', 'institution', 'in')"),
        refs,
    )
    db.execute(
        text(
            "INSERT INTO institutions (id, tenant_id, name, type, region, status, default_locale, "
            "supported_locales, time_zone, currency, country, weekend_days) "
            "SELECT :institution, :tenant, 'Fictional Academy', type, region, status, default_locale, "
            "supported_locales, 'Asia/Kolkata', currency, country, weekend_days "
            "FROM institutions WHERE region = 'in' ORDER BY id LIMIT 1"
        ),
        refs,
    )
    db.execute(
        text("INSERT INTO entitlements (tenant_id, module_id, enabled, source) VALUES (:tenant, 'M45', true, 'plan')"),
        refs,
    )
    for role, kind in (("issuer", "staff"), ("learner", "learner"), ("guardian", "guardian"), ("denied", "staff")):
        email = f"{role}@m45.invalid"
        values = {
            **refs,
            "person": f"m45-test-person-{role}",
            "profile": f"m45-test-profile-{role}",
            "user": f"m45-test-user-{role}",
            "role": f"m45-test-role-{role}",
            "assignment": f"m45-test-assignment-{role}",
            "kind": kind,
            "minor": role == "learner",
            "email": email,
        }
        refs[f"{role}_email"] = email
        for statement in (
            "INSERT INTO people (id, tenant_id, legal_name, preferred_name, is_minor, "
            "preferred_locale, retention_state) "
            "VALUES (:person, :tenant, 'M45 Test', 'M45 Test', :minor, 'en', 'active')",
            "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
            "VALUES (:user, :tenant, :person, :email, 'active', false, 0, false)",
            "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, effective_from, status) "
            "VALUES (:profile, :tenant, :person, :institution, :kind, DATE '2020-01-01', 'active')",
            "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
            "VALUES (:role, :tenant, :role, false, ARRAY['own'])",
            "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, effective_from, granted_by) "
            "VALUES (:assignment, :tenant, :user, :role, 'own', DATE '2020-01-01', :user)",
        ):
            db.execute(text(statement), values)
        permissions = {"issuer": (service.READ, service.ISSUE), "denied": ()}.get(role, (service.READ,))
        for permission in permissions:
            db.execute(
                text(
                    "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                    "VALUES (:role, :permission, :tenant)"
                ),
                {**values, "permission": permission},
            )
    db.execute(
        text(
            "INSERT INTO guardian_links (tenant_id, guardian_person_id, learner_person_id) "
            "VALUES (:tenant, 'm45-test-person-guardian', :learner_person)"
        ),
        refs,
    )
    return refs


def _credential(refs: dict[str, str], suffix: str, code: str) -> dict[str, object]:
    return {
        "id": f"m45-test-{suffix}",
        "tenant_id": refs["tenant"],
        "template_id": "m45-test-template-a",
        "institution_id": refs["institution"],
        "learner_id": "m45-test-learner",
        "format": "open_badges_3",
        "credential_uri": f"urn:uuid:11111111-1111-1111-1111-11111111111{suffix}",
        "issuer_id": "did:web:credentials.example",
        "recipient_identity_hash": HASH,
        "issued_at": ISSUED,
        "expires_at": EXPIRY,
        "status": "issued",
        "verification_code": code,
        "status_list_index": int(suffix),
        "proof_type": "DataIntegrityProof",
        "proof_verification_method": "did:web:credentials.example#key-1",
        "proof_created": ISSUED,
        "signature": SIGNATURE,
        "issued_by_staff_profile_id": refs["staff_profile"],
    }


@pytest.fixture
def records(owner: Engine) -> Iterator[dict[str, str]]:
    with owner.begin() as db:
        refs = _identities(db)
        tenant = refs["tenant"]
        db.execute(
            insert(Learner).values(
                id="m45-test-learner",
                tenant_id=tenant,
                institution_id=refs["institution"],
                person_id=refs["learner_person"],
                role_profile_id=refs["learner_profile"],
                learner_number="M45TEST",
                admission_date=date(2025, 1, 1),
                status="enrolled",
                retention_state="active",
                created_at=ISSUED,
                updated_at=ISSUED,
            )
        )
        for suffix in ("b", "a"):
            db.execute(
                insert(CredentialTemplate).values(
                    id=f"m45-test-template-{suffix}",
                    tenant_id=tenant,
                    institution_id=refs["institution"],
                    code=f"TEST-{suffix.upper()}",
                    kind="badge",
                    name="Test badge",
                    description="",
                    criteria="Complete the course",
                    outcome_ids=["outcome-b", "outcome-a"],
                    format="open_badges_3",
                    status="active",
                    created_at=ISSUED,
                    updated_at=ISSUED,
                )
            )
        for suffix, code in (("2", "TESTCODE002"), ("1", "TESTCODE001")):
            db.execute(insert(IssuedCredential).values(**_credential(refs, suffix, code)))
            db.execute(
                insert(CredentialVerification).values(
                    tenant_id=tenant,
                    verification_code=code,
                    result="valid",
                    kind="badge",
                    credential_name="Test badge",
                    institution_name="Fictional Academy",
                    issued_on=date(2026, 12, 3),
                    expires_on=date(2026, 12, 4),
                )
            )
        db.execute(
            insert(CredentialHidden).values(tenant_id=tenant, learner_id="m45-test-learner", credential_id="m45-test-2")
        )
        seed_evidence(db, refs, ISSUED)
    try:
        yield refs
    finally:
        with owner.begin() as db:
            db.execute(text("SET LOCAL nexus.audit_maintenance = 'on'"))
            for table_name in (
                "credential_hidden",
                "credential_verifications",
                "issued_credential_evidence",
                "issued_credentials",
                "credential_templates",
                "portfolio_entries",
                "portfolios",
                "learners",
                "sessions",
                "audit_events",
                "audit_chain_heads",
                "domain_events_outbox",
                "role_assignments",
                "role_permissions",
                "roles",
                "guardian_links",
                "role_profiles",
                "users",
                "people",
                "entitlements",
                "institutions",
            ):
                tenant_table = table(table_name, column("tenant_id"))
                db.execute(delete(tenant_table).where(tenant_table.c.tenant_id == refs["tenant"]))
            db.execute(text("DELETE FROM tenants WHERE id = :tenant"), refs)


def _sign_in(client: TestClient, kc: FakeKeycloak, email: str) -> None:
    client.cookies.clear()
    redirect = client.get("/api/v1/auth/login", follow_redirects=False)
    assert redirect.status_code == 302
    params = parse_qs(urlsplit(redirect.headers["location"]).query)
    kc.claims.update(
        sub=f"m45-test-{email}",
        email=email,
        email_verified=True,
        nonce=params["nonce"][0],
        organization={"m45-test-tenant": {"id": "m45-test-tenant"}},
    )
    callback = client.get(
        "/api/v1/auth/callback", params={"state": params["state"][0], "code": "m45-test"}, follow_redirects=False
    )
    assert callback.status_code == 302, callback.json().get("error", {}).get("message")


def test_m45_reads(
    client: TestClient, kc: FakeKeycloak, owner: Engine, records: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "_now", lambda: EXPIRY)
    assert client.get(f"{TEMPLATES}?page=0").status_code == 401

    _sign_in(client, kc, records["denied_email"])
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = :tenant AND module_id = 'M45'")
    with owner.begin() as db:
        db.execute(switch, {**records, "enabled": False})
    disabled = client.get(f"{TEMPLATES}?page=0")
    assert disabled.status_code == 403
    assert disabled.json()["error"]["code"] == "module_disabled"
    with owner.begin() as db:
        db.execute(switch, {**records, "enabled": True})
    denied = client.get(f"{TEMPLATES}?page=0")
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "forbidden"

    _sign_in(client, kc, records["issuer_email"])
    assert client.get(f"{TEMPLATES}?page=0").status_code == 400
    template_page = client.get(TEMPLATES, params={"page": 2, "pageSize": 1}).json()
    assert template_page["total"] == 2
    assert template_page["page"] == 2
    assert template_page["pageSize"] == 1
    assert template_page["items"][0]["id"] == "m45-test-template-b"
    assert template_page["items"][0]["outcomeIds"] == ["outcome-b", "outcome-a"]
    issued = client.get(PATH, params={"page": 1, "pageSize": 1}).json()
    assert issued["total"] == 2
    item = issued["items"][0]
    assert item["id"] == "m45-test-1"
    assert item["status"] == "expired"
    assert item["evidenceEntryIds"] == ["m45-test-entry-1", "m45-test-entry-2"]
    assert item["proof"]["verificationMethod"] == "did:web:credentials.example#key-1"
    assert item["recipientIdentityHash"] == HASH
    assert "signature" not in item
    assert "requestKeys" not in item
    assert client.get(f"{PATH}/m45-test-1").json() == item
    assert client.get(f"{PATH}/missing").status_code == 404
    assert client.get(f"{PATH}/hidden").json() == {"credentialIds": []}

    _sign_in(client, kc, records["guardian_email"])
    assert [item["id"] for item in client.get(PATH).json()["items"]] == ["m45-test-1"]
    assert client.get(f"{PATH}/m45-test-1").status_code == 200
    assert client.get(f"{PATH}/m45-test-2").status_code == 404
    assert client.get(f"{PATH}/hidden").json() == {"credentialIds": []}
    with owner.begin() as db:
        db.execute(text("UPDATE people SET is_minor = false WHERE id = :learner_person"), records)
    assert client.get(PATH).json()["items"] == []
    assert client.get(f"{PATH}/m45-test-1").status_code == 404

    _sign_in(client, kc, records["learner_email"])
    assert [item["id"] for item in client.get(PATH).json()["items"]] == ["m45-test-1", "m45-test-2"]
    assert client.get(f"{PATH}/hidden").json() == {"credentialIds": ["m45-test-2"]}
    assert client.get(f"{PATH}/m45-test-2").status_code == 200
