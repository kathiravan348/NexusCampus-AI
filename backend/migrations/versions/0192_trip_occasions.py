"""Add trip occasion kind and optional same-tenant source link (NEX-836, ENH-M66-009).

Revision ID: 0192_trip_occasions
Revises: 0191_trip_travel
Create Date: 2026-12-26
"""

from alembic import op

revision = "0192_trip_occasions"
down_revision = "0191_trip_travel"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE trips
            ADD COLUMN occasion_kind VARCHAR(24) NOT NULL DEFAULT 'trip',
            ADD COLUMN source_ref_id VARCHAR(128) NULL;

        ALTER TABLE trips
            ADD CONSTRAINT ck_trips_occasion_kind CHECK (
                occasion_kind IN ('trip','event','match','exam','camp','industrial_visit')
            ),
            ADD CONSTRAINT ck_trips_occasion_source CHECK (
                (occasion_kind IN ('event','match','exam')) = (source_ref_id IS NOT NULL)
            ),
            ADD CONSTRAINT ck_trips_source_ref_id CHECK (
                source_ref_id IS NULL OR (length(btrim(source_ref_id)) > 0 AND length(source_ref_id) <= 128)
            );

        CREATE INDEX ix_trips_tenant_occasion_source
            ON trips (tenant_id, occasion_kind, source_ref_id)
            WHERE source_ref_id IS NOT NULL;

        GRANT UPDATE (occasion_kind, source_ref_id) ON trips TO nexus_app;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS ix_trips_tenant_occasion_source;
        ALTER TABLE trips
            DROP CONSTRAINT IF EXISTS ck_trips_source_ref_id,
            DROP CONSTRAINT IF EXISTS ck_trips_occasion_source,
            DROP CONSTRAINT IF EXISTS ck_trips_occasion_kind,
            DROP COLUMN IF EXISTS source_ref_id,
            DROP COLUMN IF EXISTS occasion_kind;
        """
    )
