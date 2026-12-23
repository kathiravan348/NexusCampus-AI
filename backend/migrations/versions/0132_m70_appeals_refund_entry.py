"""Record when an appeal was sent and to how many, and the ledger entry of a refunded gift (D281)."""

import sqlalchemy as sa
from alembic import op

revision = "0132_m70_appeals_refund_entry"
down_revision = "0131_m60_visitor_photos"
branch_labels = None
depends_on = None

_SENDING = "sent_at, sent_by_staff_profile_id, sent_segment_id, recipients, not_reachable"
_ENTRY = "uq_journal_entries_ref_tenant"


def _trigger(changes: str) -> None:
    op.execute(f"""CREATE OR REPLACE FUNCTION m70_immutable_donation() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                {changes}
            END IF;
            RAISE EXCEPTION 'Donations are immutable except for a refund';
        END $$""")


_REFUND = """IF OLD.refunded_at IS NULL AND NEW.refunded_at IS NOT NULL AND
                    (to_jsonb(OLD) - 'refunded_at') = (to_jsonb(NEW) - 'refunded_at') THEN
                    RETURN NEW;
                END IF;"""
_POSTED = """IF OLD.refunded_at IS NOT NULL AND OLD.refund_entry_id IS NULL AND NEW.refund_entry_id IS NOT NULL AND
                    (to_jsonb(OLD) - 'refund_entry_id') = (to_jsonb(NEW) - 'refund_entry_id') THEN
                    RETURN NEW;
                END IF;"""


def upgrade() -> None:
    op.add_column("appeal_drafts", sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("appeal_drafts", sa.Column("sent_by_staff_profile_id", sa.String(128), nullable=True))
    op.add_column("appeal_drafts", sa.Column("sent_segment_id", sa.String(128), nullable=True))
    op.add_column("appeal_drafts", sa.Column("recipients", sa.Integer(), nullable=True))
    op.add_column("appeal_drafts", sa.Column("not_reachable", sa.Integer(), nullable=True))
    op.create_foreign_key(
        None, "appeal_drafts", "role_profiles", ["sent_by_staff_profile_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.create_foreign_key(
        None, "appeal_drafts", "donor_segments", ["sent_segment_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.create_check_constraint(
        op.f("ck_appeal_drafts_rule_9"),
        "appeal_drafts",
        "num_nonnulls(sent_at, sent_by_staff_profile_id, recipients, not_reachable) IN (0, 4)",
    )
    op.create_check_constraint(
        op.f("ck_appeal_drafts_rule_10"),
        "appeal_drafts",
        "sent_at IS NULL OR (decision IN ('accepted','edited') AND sent_at >= decided_at)",
    )
    op.create_check_constraint(
        op.f("ck_appeal_drafts_rule_11"), "appeal_drafts", "sent_segment_id IS NULL OR sent_at IS NOT NULL"
    )
    op.create_check_constraint(
        op.f("ck_appeal_drafts_rule_12"), "appeal_drafts", "recipients >= 1 AND not_reachable >= 0"
    )
    op.execute(f"GRANT UPDATE ({_SENDING}) ON appeal_drafts TO nexus_app")

    op.create_unique_constraint(_ENTRY, "journal_entries", ["id", "tenant_id"])
    op.add_column("donations", sa.Column("refund_entry_id", sa.String(128), nullable=True))
    op.create_foreign_key(
        "fk_donations_refund_entry",
        "donations",
        "journal_entries",
        ["refund_entry_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.create_unique_constraint("uq_donations_refund_entry", "donations", ["refund_entry_id"])
    op.create_check_constraint(
        op.f("ck_donations_rule_10"), "donations", "refund_entry_id IS NULL OR refunded_at IS NOT NULL"
    )
    _trigger(f"{_REFUND}\n                {_POSTED}")
    op.execute("GRANT UPDATE (refund_entry_id) ON donations TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (refund_entry_id) ON donations FROM nexus_app")
    _trigger(_REFUND)
    op.drop_column("donations", "refund_entry_id")
    op.drop_constraint(_ENTRY, "journal_entries", type_="unique")
    op.execute(f"REVOKE UPDATE ({_SENDING}) ON appeal_drafts FROM nexus_app")
    for name in ("not_reachable", "recipients", "sent_segment_id", "sent_by_staff_profile_id", "sent_at"):
        op.drop_column("appeal_drafts", name)
