"""Service desk database tests."""

from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, Table

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceDeskAiSuggestion, ServiceRequest, ServiceRequestEvent

CATALOGUE = cast(Table, ServiceCatalogueItem.__table__)
REQUESTS = cast(Table, ServiceRequest.__table__)
EVENTS = cast(Table, ServiceRequestEvent.__table__)
SUGGESTIONS = cast(Table, ServiceDeskAiSuggestion.__table__)
TABLES = (CATALOGUE, REQUESTS, EVENTS, SUGGESTIONS)
NOW = datetime(2026, 12, 12, 6, tzinfo=UTC)
SUBJECT = "Classroom materials"
BODY = "Please replace worn materials."
COMMENT = "Materials have been ordered."
DRAFT = "A replacement is on the way."


async def seal(cipher: FieldCipher, tenant: str) -> dict[str, str]:
    encrypted = {}
    for table, column, content in (
        (REQUESTS, "subject", SUBJECT),
        (REQUESTS, "body", BODY),
        (EVENTS, "text", COMMENT),
        (SUGGESTIONS, "draft_text", DRAFT),
    ):
        field = ENCRYPTED_COLUMNS[table.name, column]
        assert field.purpose == "tenant_data" and field.field == f"{table.name}.{column}"
        encrypted[column] = await cipher.encrypt(key_name(tenant, field.purpose), field.field, content)
    return encrypted


def seed(conn: Connection, suffix: str, encrypted: dict[str, str]) -> None:
    tenant = f"ten-{suffix}"
    prefix = f"m63-{suffix}-"
    primary = "per-ls-arjun" if suffix == "ls" else "per-rv-helen"
    conn.execute(
        CATALOGUE.insert().values(
            id=prefix + "catalogue",
            tenant_id=tenant,
            code="SUPPLIES",
            name="Classroom supplies",
            category="academic",
            audience=["staff", "learner"],
            owner_role_code="campus_admin",
            sla_first_response_hours=24,
            sla_resolve_hours=48,
            active=True,
        )
    )
    cases: list[tuple[str, str, str | None, list[str]]] = [("own", "request", primary, [])]
    if suffix == "ls":
        cases += [
            ("another", "complaint", "per-ls-priya", []),
            ("anonymous", "grievance", None, []),
            ("named", "grievance", primary, ["per-ls-priya", "per-ls-sunita"]),
        ]
    for index, (name, kind, raiser, named) in enumerate(cases, 1):
        conn.execute(
            REQUESTS.insert().values(
                id=prefix + name,
                tenant_id=tenant,
                reference=f"SR-{index:04}",
                client_id=UUID(int=index, version=4),
                kind=kind,
                catalogue_item_id=prefix + "catalogue" if kind == "request" else None,
                raised_by_person_id=raiser,
                anonymous=raiser is None,
                subject=encrypted["subject"],
                body=encrypted["body"],
                named_person_ids=named,
                priority="normal",
                status="open",
                due_by=NOW + timedelta(days=2),
                sla_breached=False,
                attachment_file_ids=["file-opaque"],
                created_at=NOW,
                updated_at=NOW,
            )
        )
        for visibility in ("requester", "internal"):
            conn.execute(
                EVENTS.insert().values(
                    id=f"{prefix}{name}-{visibility}",
                    tenant_id=tenant,
                    service_request_id=prefix + name,
                    kind="comment",
                    visibility=visibility,
                    text=encrypted["text"],
                    created_at=NOW,
                )
            )
    conn.execute(
        SUGGESTIONS.insert().values(
            id=prefix + "suggestion",
            tenant_id=tenant,
            service_request_id=prefix + "own",
            kind="answer_draft",
            ai_generated=True,
            draft_text=encrypted["draft_text"],
            reasons=["Supply request"],
            decision="pending",
            created_at=NOW,
        )
    )
