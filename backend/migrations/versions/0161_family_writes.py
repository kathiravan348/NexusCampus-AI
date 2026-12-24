"""A guardian link counts from its first to its last day (NEX-794, D318)."""

from alembic import op

revision = "0161_family_writes"
down_revision = "0160_learner_writes"
branch_labels = None
depends_on = None

# The day is the one at the learner's institution. A learner without a record there counts in UTC.
TODAY = """(now() AT TIME ZONE coalesce(
    (SELECT min(i.time_zone) FROM learners l
       JOIN institutions i ON i.id = l.institution_id AND i.tenant_id = l.tenant_id
      WHERE l.person_id = r.learner_person_id AND l.tenant_id = r.tenant_id), 'UTC'))::date"""
CURRENT = f"r.effective_from <= {TODAY} AND (r.effective_to IS NULL OR r.effective_to >= {TODAY})"
SAME = (
    "r.tenant_id = g.tenant_id AND r.guardian_person_id = g.guardian_person_id "
    "AND r.learner_person_id = g.learner_person_id"
)


WRITES = {
    "households": ("name,address,learner_person_ids,guardian_person_ids,primary_language,updated_at", "created_at"),
    "guardian_relationships": (
        "kind,parental_responsibility,lives_with_learner,contact_priority,pickup_right,court_order_note,"
        "effective_from,effective_to,updated_at",
        "guardian_person_id,learner_person_id,created_at",
    ),
    "authorised_pickups": (
        "valid_to",
        "learner_person_id,name,phone,relationship_label,valid_from,added_by_person_id,created_at",
    ),
}


def upgrade() -> None:
    for table, (editable, fixed) in WRITES.items():
        op.execute(f"GRANT INSERT (id,tenant_id,{editable},{fixed}), UPDATE ({editable}) ON {table} TO nexus_app")
    op.execute("ALTER TABLE guardian_relationships ADD CONSTRAINT uq_guardian_tenant UNIQUE(id,tenant_id)")
    op.execute("""CREATE TABLE court_restriction_ends (
        id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        relationship_id varchar(128) NOT NULL, ended_on date NOT NULL, proof text NOT NULL,
        old_note text NOT NULL, staff_person_id varchar(128) NOT NULL,
        FOREIGN KEY (relationship_id,tenant_id) REFERENCES guardian_relationships(id,tenant_id),
        FOREIGN KEY (staff_person_id,tenant_id) REFERENCES people(id,tenant_id))""")
    op.execute("CREATE INDEX ix_court_restriction_ends_tenant_id ON court_restriction_ends(tenant_id)")
    op.execute("ALTER TABLE court_restriction_ends ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE court_restriction_ends FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON court_restriction_ends "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("REVOKE ALL ON court_restriction_ends FROM nexus_app")
    op.execute("GRANT SELECT, INSERT ON court_restriction_ends TO nexus_app")
    # `security_invoker`: row level security applies to whoever reads the view, not to its owner.
    op.execute(
        f"""CREATE VIEW current_guardians WITH (security_invoker = true) AS
        SELECT g.tenant_id, g.guardian_person_id, g.learner_person_id FROM guardian_links g
         WHERE NOT EXISTS (SELECT 1 FROM guardian_relationships r WHERE {SAME})
        UNION
        SELECT r.tenant_id, r.guardian_person_id, r.learner_person_id FROM guardian_relationships r WHERE {CURRENT}"""
    )
    op.execute("GRANT SELECT ON current_guardians TO nexus_app")


def downgrade() -> None:
    op.execute("DROP VIEW current_guardians")
    op.execute("DROP TABLE court_restriction_ends")
    op.execute("ALTER TABLE guardian_relationships DROP CONSTRAINT uq_guardian_tenant")
    for table, (editable, fixed) in WRITES.items():
        op.execute(f"REVOKE INSERT (id,tenant_id,{editable},{fixed}), UPDATE ({editable}) ON {table} FROM nexus_app")
