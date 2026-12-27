"""Stage 7 demo rows (M73 to M81), under the caller's tenant scope (NEX-705, D306).

A row is written only when it is not there yet: approved reports and published pages may not change, and what somebody
did in the demo stays until a reset. Secrets are random and shown to nobody: no demo client, server or device signs in.
"""

from hashlib import sha256
from secrets import token_hex
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, column, select, table
from sqlalchemy.dialects.postgresql import JSONB, insert

from nexus.seed.stage3 import _JSON, Row, Sealer, _columns, _snake

#: The platform's own rows: every tenant reads them and a tenant's reset leaves them alone. Parents first.
GLOBAL_TABLES: tuple[tuple[str, str], ...] = (
    ("marketplaceExtensions", "marketplace_extensions"),
    ("extensionVersions", "extension_versions"),
    ("extensionReviews", "extension_reviews"),
    ("esgFactors", "esg_emission_factors"),
)
# Parents first. The trust centre (M82) belongs to the control backend's seed.
STAGE7_TABLES: tuple[tuple[str, str], ...] = (
    # M73 (0134)
    ("groupKpiValues", "group_kpi_values"),
    ("groupCatalogueItems", "group_catalogue_items"),
    ("catalogueAdoptions", "catalogue_adoptions"),
    ("groupSettings", "group_settings"),
    ("settingOverrides", "setting_overrides"),
    ("franchiseAgreements", "franchise_agreements"),
    ("royaltyStatements", "royalty_statements"),
    ("comparisonSuggestions", "comparison_suggestions"),
    # M74 (0135)
    ("reportDefinitions", "report_definitions"),
    ("reportSchedules", "report_schedules"),
    ("reportRuns", "report_runs"),
    ("dashboards", "report_dashboards"),
    ("nlReportDrafts", "report_drafts"),
    # M75 (0138)
    ("apiClients", "api_clients"),
    ("webhookSubscriptions", "webhook_subscriptions"),
    ("webhookDeliveries", "webhook_deliveries"),
    ("integrationConnections", "integration_connections"),
    ("syncJobs", "integration_sync_jobs"),
    ("fieldMappings", "integration_field_mappings"),
    ("mappingSuggestions", "integration_mapping_suggestions"),
    # M76 (0142)
    ("extensionInstalls", "extension_installs"),
    # M78 (0144)
    ("websites", "websites"),
    ("websitePages", "website_pages"),
    ("websitePageDrafts", "website_page_drafts"),
    # M77 (0146)
    ("mobileAppFiles", "mobile_app_files"),
    ("mobileAppProfiles", "mobile_app_profiles"),
    ("mobileAppSigningKeys", "mobile_app_signing_keys"),
    ("mobileAppBuilds", "mobile_app_builds"),
    ("mobileAppListings", "mobile_app_listings"),
    ("mobileAppReleases", "mobile_app_releases"),
    # M79 (0148)
    ("edgeNodes", "edge_nodes"),
    ("edgeHealth", "edge_health"),
    ("edgeEnrolments", "edge_enrolments"),
    ("edgeConflicts", "edge_sync_conflicts"),
    # M80 (0150)
    ("iotDevices", "iot_devices"),
    ("iotIdentities", "iot_device_identities"),
    ("iotReadings", "iot_readings"),
    ("iotAccessEvents", "iot_access_events"),
    ("iotMeters", "iot_energy_meters"),
    ("iotSuggestions", "iot_energy_suggestions"),
    # M81 (0152)
    ("esgRecords", "esg_resource_records"),
    ("esgFactors", "esg_emission_factors"),
    ("esgReports", "esg_carbon_reports"),
    ("esgReportDrafts", "esg_report_drafts"),
    # M92 (0203), Stage 10
    ("cameraRecorders", "camera_recorders"),
    ("cameras", "cameras"),
    ("cameraProblems", "camera_problems"),
    ("cameraClassroomRules", "camera_classroom_rules"),
    ("cameraViewers", "camera_viewers"),
    ("cameraViewings", "camera_viewings"),
)
STAGE7_TABLES_CHILD_FIRST: tuple[str, ...] = (
    # Never seeded, but they refer to seeded rows.
    "camera_incident_checks",
    "vehicle_trackers",
    "edge_passes",
    "lti_scores",
    "lti_line_items",
    "lti_tools",
    *(name for _, name in reversed(STAGE7_TABLES)),
)
#: Rows that never change once written. Dev reset only: the trigger is off inside the reset's transaction.
RESET_SQL: dict[str, tuple[str, ...]] = {
    name: (
        f"ALTER TABLE {name} DISABLE TRIGGER {trigger}",
        f"DELETE FROM {name} WHERE tenant_id = :t",  # noqa: S608
        f"ALTER TABLE {name} ENABLE TRIGGER {trigger}",
    )
    for name, trigger in {
        "royalty_statements": "royalty_statement_immutable",
        "iot_access_events": "iot_access_events_append_only",
        "esg_carbon_reports": "esg_carbon_reports_keep_approved",
    }.items()
}
#: Fixtures without a tenant of their own: the parent's list, and the field that names the parent.
_PARENT = {
    "webhookDeliveries": ("webhookSubscriptions", "subscriptionId"),
    "syncJobs": ("integrationConnections", "connectionId"),
    "mappingSets": ("integrationConnections", "connectionId"),
    "websitePages": ("websites", "siteId"),
    "mobileAppListings": ("mobileAppProfiles", "profileId"),
    "edgeHealth": ("edgeNodes", "nodeId"),
    "iotIdentities": ("iotDevices", "deviceId"),
    "iotReadings": ("iotDevices", "deviceId"),
}


def _own(data: Row, key: str, tenant_id: str) -> list[Row]:
    rows = data.get(key, [])
    if key in _PARENT:
        parents, field = _PARENT[key]
        own = {row["id"] for row in data.get(parents, []) if row["tenantId"] == tenant_id}
        return [{**row, "tenantId": tenant_id} for row in rows if row[field] in own]
    return [dict(row) for row in rows if row["tenantId"] == tenant_id]


def _app_files(data: Row, tenant_id: str) -> list[Row]:
    """What is known of the icons, pictures and finished apps that other rows name. No bytes are seeded."""
    profiles, builds = _own(data, "mobileAppProfiles", tenant_id), _own(data, "mobileAppBuilds", tenant_id)
    listings = _own(data, "mobileAppListings", tenant_id)
    named = [(row["iconFileId"], "icon", "image/png", row) for row in profiles]
    named += [(name, "screenshot", "image/png", row) for row in listings for name in row["screenshotFileIds"]]
    named += [
        (row["artifactFileId"], "build", "application/octet-stream", row) for row in builds if row["artifactFileId"]
    ]
    made = min((row["createdAt"] for row in profiles), default=None)
    return list(
        {
            name: {
                "id": name,
                "tenantId": tenant_id,
                "kind": kind,
                "objectKey": f"demo/{tenant_id}/m77/{name}",
                "contentType": content_type,
                "sizeBytes": 1024,
                "sha256": sha256(f"nexus-demo:{name}".encode()).hexdigest(),
                "createdAt": row.get("createdAt") or made,
            }
            for name, kind, content_type, row in named
        }.values()
    )


def _shaped(key: str, row: Row) -> Row:
    """What the tables hold and the contracts do not show."""
    extra: Row = {}
    if key == "dashboards":
        extra = {"embedOrigins": row["embed"]["allowedOrigins"] if row["embed"]["enabled"] else []}
    elif key == "nlReportDrafts":
        extra = row["draft"]
    elif key == "apiClients":
        extra = {"grants": [], "secretHash": token_hex(32)}  # not the hash of anything
    elif key == "webhookSubscriptions":
        extra = {"signingSecret": f"{token_hex(32)}{row['signingSecretLast4']}"}
    elif key == "syncJobs":
        extra = {"createdAt": row["startedAt"] or "2026-12-22T09:00:00Z"}
    elif key == "extensionInstalls":
        extra = {"grants": []}
    elif key == "mobileAppSigningKeys":
        extra = {"certificate": b"demo"}
    elif key == "edgeEnrolments":
        extra = {"codeHash": token_hex(32)}
    elif key == "iotIdentities":
        name = f"nexus-demo:iot_device_identities:{row['certificateFingerprint']}"
        extra = {"id": str(uuid5(NAMESPACE_URL, name)), "certificate": "demo"}
    return {**row, **extra}


def tenant_rows(data: Row, key: str, tenant_id: str) -> list[Row]:
    if key == "mobileAppFiles":
        return _app_files(data, tenant_id)
    if key == "fieldMappings":
        return [
            {**mapping, "tenantId": tenant_id, "position": position}
            for group in _own(data, "mappingSets", tenant_id)
            for position, mapping in enumerate(group["mappings"])
        ]
    return [_shaped(key, row) for row in _own(data, key, tenant_id)]


def _write(conn: Connection, name: str, rows: list[Row], sealer: Sealer | None) -> int:
    columns = _columns(conn, name)
    target = table(
        name, *(column(field, JSONB(none_as_null=True) if kind in _JSON else None) for field, kind in columns.items())
    )
    for row in rows:
        record: dict[str, Any] = {_snake(field): value for field, value in row.items() if _snake(field) in columns}
        tenant_id = record.get("tenant_id")
        if sealer is not None:
            record = {field: sealer.seal(str(tenant_id), name, field, value) for field, value in record.items()}
        if "id" in record:
            found = conn.execute(select(target).where(target.c.id == record["id"])).mappings().first()
            if found is not None:
                if found.get("tenant_id") != tenant_id:
                    raise ValueError(f"Cannot seed {name}: a fixture ID belongs to a different tenant")
                continue
        conn.execute(insert(target).values(record).on_conflict_do_nothing())
    return len(rows)


def seed_stage7_globals(conn: Connection, data: Row) -> dict[str, int]:
    return {
        name: _write(conn, name, rows, None)
        for key, name in GLOBAL_TABLES
        if (rows := [row for row in data.get(key, []) if row.get("tenantId") is None])
    }


def seed_stage7(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Writes one tenant's missing Stage 7 rows and returns how many the demo has per table."""
    return {
        name: _write(conn, name, rows, sealer)
        for key, name in STAGE7_TABLES
        if (rows := tenant_rows(data, key, tenant_id))
    }
