"""M12 application and decision grants. Tenant RLS remains forced."""

from alembic import op

revision = "0162_admissions"
down_revision = "0161_family_writes"
branch_labels = None
depends_on = None

GRANTS = {
    "form_definitions": "INSERT (id, tenant_id, entity, name, field_keys, public, published)",
    "enquiries": "UPDATE (status, updated_at)",
    "applications": (
        "INSERT (id, tenant_id, institution_id, enquiry_id, application_number, form_id, academic_year_id, "
        "program_id, year_level_id, applicant_person_id, guardian_person_ids, answers, "
        "sensitive_answers, document_ids, "
        "status, submitted_at, decided_at, created_at, updated_at), UPDATE (status, decided_at, updated_at)"
    ),
    "admission_offers": (
        "INSERT (id, tenant_id, application_id, class_group_id, expires_on, status, responded_at, created_at), "
        "UPDATE (status, responded_at)"
    ),
    "waitlist_entries": "INSERT (id, tenant_id, application_id, program_id, position, added_at)",
}


def upgrade() -> None:
    op.execute("""CREATE POLICY admissions_form_only ON form_definitions AS RESTRICTIVE
        FOR INSERT TO nexus_app WITH CHECK (entity='application' AND NOT public AND published
        AND field_keys='["applicationNumber","dateOfBirth"]'::jsonb)""")
    for table, rights in GRANTS.items():
        op.execute(f"GRANT {rights} ON {table} TO nexus_app")


def downgrade() -> None:
    op.execute("DROP POLICY admissions_form_only ON form_definitions")
    for table, rights in GRANTS.items():
        op.execute(f"REVOKE {rights} ON {table} FROM nexus_app")
