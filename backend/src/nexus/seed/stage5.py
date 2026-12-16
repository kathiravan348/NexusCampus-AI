"""Stage 5 demo fixtures, written under the caller's tenant scope."""

from collections.abc import Callable
from typing import cast
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, column, table, text
from sqlalchemy.dialects.postgresql import JSONB, insert

from nexus.seed.stage3 import _JSON, Row, Sealer, _columns, _snake, _upsert

# Parents first. Cover requests depend on leave requests and the Stage 3 timetable.
STAGE5_TABLES = (
    ("positions", "positions"),
    ("staffEmployments", "staff_employments"),
    ("onboardingTasks", "onboarding_tasks"),
    ("jobPosts", "job_posts"),
    ("applicants", "applicants"),
    ("cvScreeningSuggestions", "cv_screening_suggestions"),
    ("interviews", "interviews"),
    ("offers", "offers"),
    ("shifts", "shifts"),
    ("shiftAssignments", "shift_assignments"),
    ("staffClockEvents", "staff_clock_events"),
    ("staffAttendanceDays", "staff_attendance_days"),
    ("leaveTypes", "leave_types"),
    ("leavePolicies", "leave_policies"),
    ("leaveBalances", "leave_balances"),
    ("staffLeaveRequests", "staff_leave_requests"),
    ("salaryStructures", "salary_structures"),
    ("payRuns", "pay_runs"),
    ("payslips", "payslips"),
    ("statutoryFilings", "statutory_filings"),
    ("bankPaymentFiles", "bank_payment_files"),
    ("payrollAnomalyFlags", "payroll_anomaly_flags"),
    ("appraisalCycles", "appraisal_cycles"),
    ("staffGoals", "staff_goals"),
    ("staffObservations", "staff_observations"),
    ("appraisalReviews", "appraisal_reviews"),
    ("pdCourses", "pd_courses"),
    ("staffCertifications", "staff_certifications"),
    ("appraisalAiSuggestions", "appraisal_ai_suggestions"),
    ("coverRequests", "cover_requests"),
    ("coverProposals", "cover_proposals"),
    ("coverAssignments", "cover_assignments"),
    ("coverFairnessRules", "cover_fairness_rules"),
    # Part 2 (NEX-457): M57 inventory and audits, M58 procurement, M59 facilities, M63 service desk, M89 labs.
    ("inventoryStores", "inventory_stores"),
    ("stockItems", "stock_items"),
    ("stockLevels", "stock_levels"),
    ("stockMovements", "stock_movements"),
    ("assets", "assets"),
    ("stockCounts", "stock_counts"),
    ("stockCountLines", "stock_count_lines"),
    ("assetAudits", "asset_audits"),
    ("assetAuditLines", "asset_audit_lines"),
    ("stockReorderSuggestions", "stock_reorder_suggestions"),
    ("vendors", "vendors"),
    ("purchaseRequisitions", "purchase_requisitions"),
    ("vendorQuotes", "vendor_quotes"),
    ("procurementQuoteComparisons", "procurement_quote_comparisons"),
    ("purchaseOrders", "purchase_orders"),
    ("goodsReceipts", "goods_receipts"),
    ("vendorInvoices", "vendor_invoices"),
    ("purchaseThreeWayMatches", "purchase_three_way_matches"),
    ("facilityBookings", "facility_bookings"),
    ("maintenanceTickets", "maintenance_tickets"),
    ("maintenancePlans", "maintenance_plans"),
    ("maintenanceAiTriages", "maintenance_ai_triages"),
    ("serviceCatalogueItems", "service_catalogue_items"),
    ("serviceRequests", "service_requests"),
    ("serviceRequestEvents", "service_request_events"),
    ("serviceDeskAiSuggestions", "service_desk_ai_suggestions"),
    ("labSafetyLogEntries", "lab_safety_log_entries"),
    ("labRiskChecks", "lab_risk_checks"),
    ("equipmentCalibrations", "equipment_calibrations"),
    ("practicalCompetencies", "practical_competencies"),
    ("practicalLogEntries", "practical_log_entries"),
    # Part 3 (NEX-458): M87 aid, M88 returns and archive, M90 governance and policies, M71 research, M72 accreditation.
    ("aidSponsors", "aid_sponsors"),
    ("aidProgrammes", "aid_programmes"),
    ("aidApplications", "aid_applications"),
    ("aidMeansTests", "aid_means_tests"),
    ("aidEligibilityMatches", "aid_eligibility_matches"),
    ("aidAwards", "aid_awards"),
    ("aidRenewalChecks", "aid_renewal_checks"),
    ("aidDisbursements", "aid_disbursements"),
    ("aidSponsorReports", "aid_sponsor_reports"),
    ("statutoryReturnRuns", "statutory_return_runs"),
    ("statutoryReturnIssues", "statutory_return_issues"),
    ("archiveRecords", "archive_records"),
    ("archiveRecordVersions", "archive_record_versions"),
    ("governanceBodies", "governance_bodies"),
    ("governanceMeetings", "governance_meetings"),
    ("governanceResolutions", "governance_resolutions"),
    ("governanceMinutes", "governance_minutes"),
    ("governanceMinutesAiSummaries", "governance_minutes_ai_summaries"),
    ("policies", "policies"),
    ("policyVersions", "policy_versions"),
    ("policyAcknowledgements", "policy_acknowledgements"),
    ("researchProjects", "research_projects"),
    ("researchGrants", "research_grants"),
    ("researchBudgetLines", "research_budget_lines"),
    ("researchPublications", "research_publications"),
    ("researchEthicsApprovals", "research_ethics_approvals"),
    ("accreditationFrameworks", "accreditation_frameworks"),
    ("accreditationCriteria", "accreditation_criteria"),
    ("accreditationEvidenceLinks", "accreditation_evidence_links"),
    ("accreditationSelfStudyReports", "accreditation_self_study_reports"),
)
STAGE5_TABLES_CHILD_FIRST = tuple(table for _, table in reversed(STAGE5_TABLES))

_COMPOSITE_KEYS = {
    "staff_attendance_days": ("tenant_id", "staff_profile_id", "date"),
    "leave_balances": ("tenant_id", "staff_profile_id", "leave_type_id", "year"),
    "stock_levels": ("tenant_id", "store_id", "stock_item_id"),
    "purchase_three_way_matches": ("tenant_id", "vendor_invoice_id"),
}
# Contract shapes without `tenantId` take their parent's tenant: (parent collection, parent id field).
_PARENT_TENANT = {
    "purchaseThreeWayMatches": ("vendorInvoices", "vendorInvoiceId"),
    "accreditationCriteria": ("accreditationFrameworks", "frameworkId"),
}


def _ref(field: str, prefix: str) -> Callable[[Row], Row]:
    """A contract `{entity, id}` reference stored as `<prefix>_entity` / `<prefix>_id` columns."""

    def reshape(row: Row) -> Row:
        rest = {k: v for k, v in row.items() if k != field}
        ref = row.get(field) or {}
        return {**rest, f"{prefix}Entity": ref.get("entity"), f"{prefix}Id": ref.get("id")}

    return reshape


def _subject(row: Row) -> Row:
    """A policy acknowledgement subject: staff / guardian profiles and learners live in different columns."""
    subject = row["subject"]
    column = "learnerId" if subject["kind"] == "learner" else "roleProfileId"
    rest = {k: v for k, v in row.items() if k != "subject"}
    return {**rest, "subjectKind": subject["kind"], column: subject["id"]}


# Contract shapes the database stores in another form (nested references flattened into columns).
_RESHAPE: "dict[str, Callable[[Row], Row]]" = {
    "statutoryReturnIssues": _ref("recordRef", "record"),
    "archiveRecords": _ref("subject", "subject"),
    "accreditationEvidenceLinks": _ref("sourceRef", "source"),
    "policyAcknowledgements": _subject,
}
# Rows shared by every tenant (D176, D185): no tenant, or a null one; upserted once and kept across tenant resets.
_GLOBAL_TABLES = (
    ("payrollRulePacks", "payroll_rule_packs"),
    ("statutoryReturnPacks", "statutory_return_packs"),
    ("accreditationFrameworks", "accreditation_frameworks"),
    ("accreditationCriteria", "accreditation_criteria"),
)
# Criteria have no tenant column: a reset clears them through the tenant's frameworks.
# WORM versions (D185) are never updated: a re-run leaves them as written. A dev reset is the one place they are
# deleted, with the trigger off only inside the reset's transaction (ALTER TABLE holds an exclusive lock till commit).
_APPEND_ONLY = {"archive_record_versions"}
RESET_SQL: dict[str, tuple[str, ...]] = {
    "accreditation_criteria": (
        "DELETE FROM accreditation_criteria WHERE framework_id IN "
        "(SELECT id FROM accreditation_frameworks WHERE tenant_id = :t)",
    ),
    "archive_record_versions": (
        "ALTER TABLE archive_record_versions DISABLE TRIGGER archive_record_versions_append_only",
        "DELETE FROM archive_record_versions WHERE tenant_id = :t",
        "ALTER TABLE archive_record_versions ENABLE TRIGGER archive_record_versions_append_only",
    ),
}


def row_tenant(data: Row, key: str, row: Row) -> str | None:
    """The tenant a fixture row belongs to (its own `tenantId`, else its parent's)."""
    if "tenantId" in row:
        return cast(str | None, row["tenantId"])
    if key not in _PARENT_TENANT:
        return None  # a global row (D176, D185)
    parent_key, field = _PARENT_TENANT[key]
    return next((parent["tenantId"] for parent in data.get(parent_key, []) if parent["id"] == row[field]), None)


def _parents_first(rows: list[Row]) -> list[Row]:
    """Criteria reference their parent criterion: write top-level rows first."""
    return sorted(rows, key=lambda row: row.get("parentId") is not None)


def seed_stage5_globals(conn: Connection, data: Row) -> dict[str, int]:
    counts: dict[str, int] = {}
    for key, table_name in _GLOBAL_TABLES:
        rows = _parents_first([row for row in data.get(key, []) if row_tenant(data, key, row) is None])
        if not rows:
            continue
        columns = _columns(conn, table_name)
        for row in rows:
            _upsert(conn, table_name, columns, {_snake(f): v for f, v in row.items() if _snake(f) in columns})
        counts[table_name] = len(rows)
    return counts


def seed_stage5(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert one tenant's demo rows and return the number written per table."""
    counts: dict[str, int] = {}
    for key, table_name in STAGE5_TABLES:
        reshape = _RESHAPE.get(key, dict)
        rows = [
            reshape({**row, "tenantId": tenant_id})
            for row in data.get(key, [])
            if row_tenant(data, key, row) == tenant_id
        ]
        if not rows:
            continue
        columns = _columns(conn, table_name)
        if "tenant_id" not in columns:
            # Tenant-owned through a parent (criteria): the parent's tenant guard already ran.
            for row in _parents_first(rows):
                _upsert(conn, table_name, columns, {_snake(f): v for f, v in row.items() if _snake(f) in columns})
            counts[table_name] = len(rows)
            continue
        destination = table(
            table_name,
            *(column(name, JSONB(none_as_null=True) if kind in _JSON else None) for name, kind in columns.items()),
        )
        keys = _COMPOSITE_KEYS.get(table_name, ("id",))
        for row in rows:
            record = {
                name: sealer.seal(tenant_id, table_name, name, value)
                for name, value in ((_snake(field), value) for field, value in row.items())
                if name in columns
            }
            if "client_id" in columns and "client_id" not in record:
                # Contract shapes hide the offline dedupe id; a stable one keeps re-runs idempotent.
                record["client_id"] = str(uuid5(NAMESPACE_URL, f"nexus-demo:{table_name}:{row['id']}"))
            insertion = insert(destination).values(record)
            if table_name in _APPEND_ONLY:
                conn.execute(insertion.on_conflict_do_nothing(index_elements=keys))
                owner = conn.scalar(
                    text(f"SELECT tenant_id FROM {table_name} WHERE id = :id"),  # noqa: S608
                    {"id": record["id"]},
                )
                if owner != tenant_id:
                    raise ValueError(f"Cannot seed {table_name}: a fixture ID belongs to a different tenant")
                continue
            # The migration role can bypass RLS, so a conflicting row also has to match the tenant.
            statement = insertion.on_conflict_do_update(
                index_elements=keys,
                set_={name: insertion.excluded[name] for name in record if name not in (*keys, "tenant_id")},
                where=destination.c.tenant_id == insertion.excluded.tenant_id,
            ).returning(destination.c.tenant_id)
            if conn.scalar(statement) is None:
                raise ValueError(f"Cannot seed {table_name}: a fixture ID belongs to a different tenant")
        counts[table_name] = len(rows)
    return counts
