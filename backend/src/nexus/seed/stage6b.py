"""Stage 6 (part 2) demo rows, written under the caller's tenant scope."""

from hashlib import sha256
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, and_, column, select, table
from sqlalchemy.dialects.postgresql import JSONB, insert

from nexus.seed.stage3 import _JSON, Row, Sealer, _columns, _snake
from nexus.seed.stage6 import row_tenant

STAGE6B_TABLES: tuple[tuple[str, str], ...] = (
    ("hostelBlocks", "hostel_blocks"),
    ("hostelBlockWardens", "hostel_block_wardens"),
    ("hostelRooms", "hostel_rooms"),
    ("bedAllocations", "bed_allocations"),
    ("rollCalls", "roll_calls"),
    ("rollCallMarks", "roll_call_marks"),
    ("outPasses", "out_passes"),
    ("messSubscriptions", "mess_subscriptions"),
    ("allocationSuggestions", "allocation_suggestions"),
    ("campusEvents", "campus_events"),
    ("clubs", "clubs"),
    ("clubLeaders", "club_leaders"),
    ("clubMemberships", "club_memberships"),
    ("eventRegistrations", "event_registrations"),
    ("houses", "houses"),
    ("housePoints", "house_points"),
    ("eventPlanDrafts", "event_plan_drafts"),
    ("sportTeams", "sport_teams"),
    ("sportTeamCoaches", "sport_team_coaches"),
    ("sportTeamSquad", "sport_team_squad"),
    ("sportFixtures", "sport_fixtures"),
    ("matchContributions", "match_contributions"),
    ("trainingSessions", "training_sessions"),
    ("trainingAttendance", "training_attendance"),
    ("fitnessRecords", "fitness_records"),
    ("trips", "trips"),
    ("tripStaff", "trip_staff"),
    ("tripLearners", "trip_learners"),
    ("tripVersions", "trip_versions"),
    ("tripAiDrafts", "trip_ai_drafts"),
    ("riskAssessments", "risk_assessments"),
    ("tripConsentFiles", "trip_consent_files"),
    ("tripConsents", "trip_consents"),
    ("tripPayments", "trip_payments"),
    ("tripRollCalls", "trip_roll_calls"),
    ("tripRollCallMarks", "trip_roll_call_marks"),
    ("recruiters", "recruiters"),
    ("placementDrives", "placement_drives"),
    ("placementFiles", "placement_files"),
    ("placementApplications", "placement_applications"),
    ("placementOffers", "placement_offers"),
    ("guidanceSessions", "guidance_sessions"),
    ("resumeReviews", "resume_reviews"),
    ("jobMatches", "job_matches"),
    ("internships", "internships"),
    ("logbookEntries", "logbook_entries"),
    ("employerReviews", "employer_reviews"),
    ("logbookSummaries", "logbook_summaries"),
    ("internationalFiles", "international_files"),
    ("internationalProfiles", "international_profiles"),
    ("visaRecords", "visa_records"),
    ("exchangeAgreements", "exchange_agreements"),
    ("exchangeEnrolments", "exchange_enrolments"),
    ("creditTransfers", "credit_transfers"),
    ("mobilityChecklists", "mobility_checklists"),
    ("alumni", "alumni"),
    ("alumniEvents", "alumni_events"),
    ("endowmentFunds", "endowment_funds"),
    ("campaigns", "campaigns"),
    ("donations", "donations"),
    ("donorSegments", "donor_segments"),
    ("appealDrafts", "appeal_drafts"),
)
STAGE6B_TABLES_CHILD_FIRST = tuple(name for _, name in reversed(STAGE6B_TABLES))

_CHILDREN = {
    "hostelBlockWardens": ("hostelBlocks", "wardenStaffProfileIds", "blockId", "staffProfileId"),
    "clubLeaders": ("clubs", "leaderStaffProfileIds", "clubId", "staffProfileId"),
    "sportTeamCoaches": ("sportTeams", "coachStaffProfileIds", "teamId", "staffProfileId"),
    "sportTeamSquad": ("sportTeams", "squad", "teamId", ""),
    "tripStaff": ("trips", "staffStaffProfileIds", "tripId", "staffProfileId"),
    "tripLearners": ("trips", "learnerIds", "tripId", "learnerId"),
    "tripRollCallMarks": ("tripRollCalls", "marks", "rollCallId", ""),
}
_COMPOSITE_KEYS = {
    **{_snake(key): ("tenant_id", _snake(parent), "position") for key, (_, _, parent, _) in _CHILDREN.items()},
    "roll_calls": ("id", "tenant_id"),
}
_APPEND_ONLY = frozenset(
    {
        "roll_calls",
        "roll_call_marks",
        "house_points",
        "match_contributions",
        "training_attendance",
        "trip_consents",
        "trip_payments",
        "trip_roll_calls",
        "trip_roll_call_marks",
        "employer_reviews",
        "donations",
    }
)
RESET_SQL: dict[str, tuple[str, ...]] = {
    name: (
        f"ALTER TABLE {name} DISABLE TRIGGER {trigger}",
        f"DELETE FROM {name} WHERE tenant_id = :t",  # noqa: S608
        f"ALTER TABLE {name} ENABLE TRIGGER {trigger}",
    )
    for name in sorted(_APPEND_ONLY)
    for trigger in [
        {"donations": "donation_immutable", "employer_reviews": "immutable_review"}.get(name, f"{name}_append_only")
    ]
}
# Offer letters reference applications, which themselves reference resume files.
RESET_SQL["placement_applications"] = (
    "DELETE FROM placement_files WHERE tenant_id = :t AND kind = 'offer_letter'",
    "DELETE FROM placement_applications WHERE tenant_id = :t",
)


def _file_metadata(file_id: str, tenant_id: str, at: str) -> Row:
    return {
        "id": file_id,
        "tenantId": tenant_id,
        "contentType": "application/pdf",
        "sizeBytes": 1024,
        "sha256": sha256(f"nexus-demo:{file_id}".encode()).hexdigest(),
        "objectKey": f"demo/{tenant_id}/files/{file_id}.pdf",
        "expiresAt": at,
        "completedAt": at,
        "createdAt": at,
    }


def _trip_files(data: Row, tenant_id: str) -> list[Row]:
    leaders = {row["id"]: row["leaderStaffProfileId"] for row in data.get("trips", []) if row["tenantId"] == tenant_id}
    return [
        {
            **_file_metadata(row["paperFileId"], tenant_id, row["at"]),
            "tripId": row["tripId"],
            "learnerId": row["learnerId"],
            "uploadedByStaffProfileId": leaders[row["tripId"]],
        }
        for row in data.get("tripConsents", [])
        if row["tenantId"] == tenant_id and row["paperFileId"]
    ]


def _placement_files(data: Row, tenant_id: str) -> list[Row]:
    applications = {row["id"]: row for row in data.get("placementApplications", []) if row["tenantId"] == tenant_id}
    files: dict[str, Row] = {}
    for row in applications.values():
        file_id = row["resumeFileId"]
        files[file_id] = {
            **_file_metadata(file_id, tenant_id, row["createdAt"]),
            "kind": "resume",
            "learnerId": row["learnerId"],
            "uploadedByLearnerId": row["learnerId"],
            "uploadedByUserId": row["learnerId"],
        }
    for row in data.get("placementOffers", []):
        if row["tenantId"] != tenant_id or not row["offerLetterFileId"]:
            continue
        application = applications[row["applicationId"]]
        file_id = row["offerLetterFileId"]
        staff = application["decidedByStaffProfileId"]
        files[file_id] = {
            **_file_metadata(file_id, tenant_id, row["createdAt"]),
            "kind": "offer_letter",
            "learnerId": application["learnerId"],
            "applicationId": application["id"],
            "uploadedByStaffProfileId": staff,
            "uploadedByUserId": staff,
        }
    return list(files.values())


def _tenant_rows(data: Row, key: str, tenant_id: str) -> list[Row]:
    if key == "tripConsentFiles":
        return _trip_files(data, tenant_id)
    if key == "placementFiles":
        return _placement_files(data, tenant_id)
    if key in _CHILDREN:
        parent_key, field, ref, value_key = _CHILDREN[key]
        rows = []
        for parent in data.get(parent_key, []):
            if row_tenant(data, parent_key, parent) != tenant_id:
                continue
            for position, value in enumerate(parent[field]):
                details = {value_key: value} if value_key else dict(value)
                if key == "sportTeamSquad":
                    details["squadPosition"] = details.pop("position")
                rows.append({**details, "tenantId": tenant_id, ref: parent["id"], "position": position})
        return rows
    rows = [dict(row) for row in data.get(key, []) if row_tenant(data, key, row) == tenant_id]
    if key == "placementDrives":
        for row in rows:
            eligibility = row.pop("eligibility")
            row.update(eligibility)
            row["eligibleProgrammeIds"] = row.pop("programmeIds")
    return rows


def seed_stage6b(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert one tenant's Stage 6 part 2 rows, returning counts per table."""
    counts: dict[str, int] = {}
    seed_order = list(STAGE6B_TABLES)
    seed_order.insert(seed_order.index(("placementOffers", "placement_offers")), ("offerFiles", "placement_files"))
    for key, name in seed_order:
        if key == "offerFiles":
            rows = [row for row in _placement_files(data, tenant_id) if row["kind"] == "offer_letter"]
        elif key == "placementFiles":
            rows = [row for row in _placement_files(data, tenant_id) if row["kind"] == "resume"]
        else:
            rows = _tenant_rows(data, key, tenant_id)
        if not rows:
            continue
        columns = _columns(conn, name)
        destination = table(
            name,
            *(column(field, JSONB(none_as_null=True) if kind in _JSON else None) for field, kind in columns.items()),
        )
        keys = _COMPOSITE_KEYS.get(name, ("id",))
        for row in rows:
            record = {
                field: sealer.seal(tenant_id, name, field, value)
                for field, value in ((_snake(field), value) for field, value in row.items())
                if field in columns
            }
            if "client_id" in columns and "client_id" not in record:
                record["client_id"] = str(uuid5(NAMESPACE_URL, f"nexus-demo:{name}:{row['id']}"))
            insertion = insert(destination).values(record)
            if name in _APPEND_ONLY:
                owner = conn.scalar(
                    select(destination.c.tenant_id).where(and_(*(destination.c[k] == record[k] for k in keys)))
                )
                if owner is not None:
                    if owner != tenant_id:
                        raise ValueError(f"Cannot seed {name}: a fixture ID belongs to a different tenant")
                    continue
                conn.execute(insertion.on_conflict_do_nothing(index_elements=keys))
                continue
            statement = insertion.on_conflict_do_update(
                index_elements=keys,
                set_={field: insertion.excluded[field] for field in record if field not in (*keys, "tenant_id")},
                where=destination.c.tenant_id == insertion.excluded.tenant_id,
            ).returning(destination.c.tenant_id)
            if conn.scalar(statement) is None:
                raise ValueError(f"Cannot seed {name}: a fixture ID belongs to a different tenant")
        counts[name] = counts.get(name, 0) + len(rows)
    return counts
