"""M45 database checks."""

from datetime import datetime

from sqlalchemy import Connection, text


def seed_evidence(db: Connection, refs: dict[str, str], at: datetime) -> None:
    db.execute(
        text(
            "INSERT INTO portfolios (id, tenant_id, learner_id, title, visibility, status, created_at, updated_at) "
            "VALUES ('m45-test-portfolio', :tenant, 'm45-test-learner', 'M45', 'staff_only', 'open', :at, :at)"
        ),
        {**refs, "at": at},
    )
    entries = [{**refs, "position": position, "entry": f"m45-test-entry-{position}", "at": at} for position in (2, 1)]
    db.execute(
        text(
            "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, reflection, outcome_ids, "
            "added_by_profile_id, added_by_role, added_at) "
            "VALUES (:entry, :tenant, 'm45-test-portfolio', 'reflection', 'Evidence', '{}', "
            ":learner_profile, 'learner', :at)"
        ),
        entries,
    )
    db.execute(
        text(
            "INSERT INTO issued_credential_evidence (tenant_id, credential_id, position, portfolio_entry_id) "
            "VALUES (:tenant, 'm45-test-1', :position, :entry)"
        ),
        entries,
    )
