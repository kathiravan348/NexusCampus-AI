"""M66 trip occasions: M64 event, M65 away/neutral match, M21 exam prefills, source diff/sync and refusals (NEX-836)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.m52 import manager, post
from tests.db.m60 import (
    API,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost
from tests.fake_keycloak import FakeKeycloak


def _seed_occasion_sources(conn: Connection, ids: dict[str, str], ids_b: dict[str, str]) -> dict[str, str]:
    now = datetime.now(UTC)
    starts = now + timedelta(days=3)
    ends = starts + timedelta(hours=4)

    # Use the shared second learner in TENANT_A so we can verify exact learner filtering and source diff.
    lrn2 = ensure_second_learner(conn)
    rp_l1 = str(conn.scalar(text("SELECT role_profile_id FROM learners WHERE id = :l"), {"l": ids["learner"]}))
    rp_l2 = str(conn.scalar(text("SELECT role_profile_id FROM learners WHERE id = :l"), {"l": lrn2}))

    # M64 event in TENANT_A: learner 1 registered, learner 2 cancelled.
    conn.execute(
        text(
            "INSERT INTO campus_events (id, tenant_id, campus_id, title, kind, starts_at, ends_at, venue, "
            "audiences, capacity, ticket_price, currency, status, created_by_staff_profile_id, created_at, updated_at) "
            "VALUES ('m66-evt-1', :t, :c, 'Regional Science Fair', 'academic', :s, :e, 'City Convention Centre', "
            "ARRAY['learners'], 50, NULL, NULL, 'published', :st, :n, :n)"
        ),
        {"t": TENANT_A, "c": ids["campus"], "s": starts, "e": ends, "st": ids["staff1"], "n": now},
    )
    conn.execute(
        text(
            "INSERT INTO event_registrations (id, tenant_id, event_id, attendee_kind, attendee_ref_id, guest_name, "
            "status, ticket_count, payment, wallet_entry_id, provider_reference, checked_in_at, client_id, "
            "created_at, updated_at) VALUES "
            "('m66-ereg-1', :t, 'm66-evt-1', 'learner', :rp1, NULL, 'registered', 1, 'free', "
            "NULL, NULL, NULL, NULL, :n, :n),"
            "('m66-ereg-2', :t, 'm66-evt-1', 'learner', :rp2, NULL, 'cancelled', 1, 'free', "
            "NULL, NULL, NULL, NULL, :n, :n)"
        ),
        {"t": TENANT_A, "rp1": rp_l1, "rp2": rp_l2, "n": now},
    )
    # Foreign M64 event in TENANT_B.
    conn.execute(
        text(
            "INSERT INTO campus_events (id, tenant_id, campus_id, title, kind, starts_at, ends_at, venue, "
            "audiences, capacity, ticket_price, currency, status, created_by_staff_profile_id, created_at, updated_at) "
            "VALUES ('m66-evt-b', :tb, :cb, 'Other Tenant Event', 'academic', :s, :e, 'Other Hall', "
            "ARRAY['learners'], 20, NULL, NULL, 'published', :stb, :n, :n)"
        ),
        {"tb": TENANT_B, "cb": ids_b["campus"], "s": starts, "e": ends, "stb": ids_b["staff1"], "n": now},
    )

    # M65 team + away fixture + home fixture.
    conn.execute(
        text(
            "INSERT INTO sport_teams (id, tenant_id, sport, name, age_group, gender, active) "
            "VALUES ('m66-team-1', :t, 'Football', 'Senior XI', 'U18', 'mixed', true)"
        ),
        {"t": TENANT_A},
    )
    conn.execute(
        text(
            "INSERT INTO sport_team_squad (tenant_id, team_id, position, learner_id, squad_position, captain) "
            "VALUES (:t, 'm66-team-1', 0, :l1, 'Forward', true)"
        ),
        {"t": TENANT_A, "l1": ids["learner"]},
    )
    conn.execute(
        text(
            "INSERT INTO sport_fixtures (id, tenant_id, team_id, opponent_kind, opponent_name, house_id, starts_at, "
            "venue, home_away, event_id, status, our_score, their_score, outcome, created_at, updated_at) VALUES "
            "('m66-fix-away', :t, 'm66-team-1', 'school', 'Westside High', NULL, :s, 'Westside Field', 'away', NULL, "
            "'scheduled', NULL, NULL, NULL, :n, :n), "
            "('m66-fix-home', :t, 'm66-team-1', 'school', 'Eastside High', NULL, :s, 'Home Pitch', 'home', NULL, "
            "'scheduled', NULL, NULL, NULL, :n, :n)"
        ),
        {"t": TENANT_A, "s": starts, "n": now},
    )

    # M21 exam + 1 valid hall ticket + 1 revoked hall ticket.
    cal_id = str(
        conn.scalar(
            text("SELECT id FROM academic_calendars WHERE tenant_id = :t AND institution_id = :i LIMIT 1"),
            {"t": TENANT_A, "i": ids["institution"]},
        )
    )
    conn.execute(
        text(
            "INSERT INTO exams (id, tenant_id, institution_id, academic_year_id, name, starts_on, ends_on, status) "
            "VALUES ('m66-exam-1', :t, :i, :cal, 'National Board Exam', :d1, :d2, 'scheduled')"
        ),
        {"t": TENANT_A, "i": ids["institution"], "cal": cal_id, "d1": starts.date(), "d2": starts.date()},
    )
    conn.execute(
        text(
            "INSERT INTO hall_tickets (id, tenant_id, exam_id, learner_id, ticket_number, issued_at, revoked) VALUES "
            "('m66-ht-1', :t, 'm66-exam-1', :l1, 'HT-OCC-1', :n, false), "
            "('m66-ht-2', :t, 'm66-exam-1', 'm66-lrn-2', 'HT-OCC-2', :n, true)"
        ),
        {"t": TENANT_A, "l1": ids["learner"], "n": now},
    )
    return {
        "event": "m66-evt-1",
        "event_b": "m66-evt-b",
        "away": "m66-fix-away",
        "home": "m66-fix-home",
        "exam": "m66-exam-1",
    }


def _cleanup_occasion_sources(conn: Connection) -> None:
    for stmt in (
        "DELETE FROM hall_tickets WHERE id IN ('m66-ht-1','m66-ht-2')",
        "DELETE FROM exams WHERE id = 'm66-exam-1'",
        "DELETE FROM sport_fixtures WHERE id IN ('m66-fix-away','m66-fix-home')",
        "DELETE FROM sport_team_squad WHERE team_id = 'm66-team-1'",
        "DELETE FROM sport_teams WHERE id = 'm66-team-1'",
        "DELETE FROM event_registrations WHERE id IN ('m66-ereg-1','m66-ereg-2','m66-ereg-3')",
        "DELETE FROM campus_events WHERE id IN ('m66-evt-1','m66-evt-b')",
    ):
        conn.execute(text(stmt))


def test_occasions_prefill_create_diff_sync_and_refusals(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        ids_b = tenant_ids(conn, TENANT_B)
        ids["institution"] = str(
            conn.scalar(text("SELECT institution_id FROM campuses WHERE id = :c"), {"c": ids["campus"]})
        )
        for mod in ("M21", "M64", "M65", "M66"):
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = :t AND module_id = :m"),
                {"t": TENANT_A, "m": mod},
            )
        src = _seed_occasion_sources(conn, ids, ids_b)

    try:
        # 1. Event prefill includes only registered learner (excludes cancelled learner 2).
        ev_pre = client.get(f"{API}trips/occasion-prefill", params={"kind": "event", "sourceId": src["event"]})
        assert ev_pre.status_code == 200, ev_pre.text
        ev_body = ev_pre.json()
        assert ev_body["learnerIds"] == [ids["learner"]]
        assert ev_body["suggestedTitle"] == "Regional Science Fair"

        # 2. Home match is refused (409); away match succeeds with squad learner only.
        home_res = client.get(f"{API}trips/occasion-prefill", params={"kind": "match", "sourceId": src["home"]})
        assert home_res.status_code == 409
        m_pre = client.get(f"{API}trips/occasion-prefill", params={"kind": "match", "sourceId": src["away"]})
        assert m_pre.status_code == 200, m_pre.text
        assert m_pre.json()["learnerIds"] == [ids["learner"]]

        # 3. Exam prefill includes only non-revoked hall ticket learner.
        ex_pre = client.get(f"{API}trips/occasion-prefill", params={"kind": "exam", "sourceId": src["exam"]})
        assert ex_pre.status_code == 200, ex_pre.text
        assert ex_pre.json()["learnerIds"] == [ids["learner"]]

        # 4. Foreign tenant source id is refused with 404 (on prefill and on trip create).
        foreign_res = client.get(f"{API}trips/occasion-prefill", params={"kind": "event", "sourceId": src["event_b"]})
        assert foreign_res.status_code == 404
        post(
            client,
            "trips",
            {
                "trip": {**trip_input(ids), "occasionKind": "event", "sourceRefId": src["event_b"]},
                "version": version_input(),
            },
            404,
        )
        # Camp / industrial_visit must have no sourceRefId (422 if set); linked occasion needs sourceRefId.
        post(
            client,
            "trips",
            {
                "trip": {**trip_input(ids), "occasionKind": "camp", "sourceRefId": src["event"]},
                "version": version_input(),
            },
            422,
        )

        # 5. Create event trip, match trip, exam trip and camp trip.
        ev_trip = jpost(
            client,
            "trips",
            {
                "trip": {
                    **trip_input(ids),
                    "title": ev_body["suggestedTitle"],
                    "learnerIds": ev_body["learnerIds"],
                    "occasionKind": "event",
                    "sourceRefId": src["event"],
                },
                "version": version_input(),
            },
            201,
        )
        assert ev_trip["occasionKind"] == "event"
        assert ev_trip["sourceRefId"] == src["event"]
        assert ev_trip["learnerIds"] == [ids["learner"]]

        m_trip = jpost(
            client,
            "trips",
            {
                "trip": {
                    **trip_input(ids),
                    "title": m_pre.json()["suggestedTitle"],
                    "learnerIds": m_pre.json()["learnerIds"],
                    "occasionKind": "match",
                    "sourceRefId": src["away"],
                },
                "version": version_input(),
            },
            201,
        )
        assert m_trip["occasionKind"] == "match"

        ex_trip = jpost(
            client,
            "trips",
            {
                "trip": {
                    **trip_input(ids),
                    "title": ex_pre.json()["suggestedTitle"],
                    "learnerIds": ex_pre.json()["learnerIds"],
                    "occasionKind": "exam",
                    "sourceRefId": src["exam"],
                },
                "version": version_input(),
            },
            201,
        )
        assert ex_trip["occasionKind"] == "exam"

        # 6. Source changes later: learner 2 registers and event is cancelled; trip list is a copy until manager syncs.
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE event_registrations SET status = 'registered' WHERE id = 'm66-ereg-2'"))
            conn.execute(text("UPDATE campus_events SET status = 'cancelled' WHERE id = 'm66-evt-1'"))
        sync_view = client.get(f"{API}trips/{ev_trip['id']}/occasion-sync")
        assert sync_view.status_code == 200, sync_view.text
        sv = sync_view.json()
        assert sv["sourceCancelled"] is True
        assert [x["learnerId"] for x in sv["addedLearners"]] == ["m66-lrn-2"]
        assert sv["removedLearners"] == []
        assert sv["canApply"] is True

        # Trip was NOT automatically cancelled when the source event was cancelled!
        trips_list = client.get(f"{API}trips").json()["items"]
        cur_ev_trip = next(t for t in trips_list if t["id"] == ev_trip["id"])
        assert cur_ev_trip["status"] == "planning"

        # Manager applies source learner update while in planning.
        applied = jpost(client, f"trips/{ev_trip['id']}/occasion-sync", {}, 200)
        assert applied["addedLearners"] == []
        trips_after = client.get(f"{API}trips").json()["items"]
        cur_ev_after = next(t for t in trips_after if t["id"] == ev_trip["id"])
        assert set(cur_ev_after["learnerIds"]) == {ids["learner"], "m66-lrn-2"}

        # 7. Module off refused (403).
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = false WHERE tenant_id = :t AND module_id = 'M64'"),
                {"t": TENANT_A},
            )
        off_res = client.get(f"{API}trips/occasion-prefill", params={"kind": "event", "sourceId": src["event"]})
        assert off_res.status_code == 403
        # The trip itself can still be edited: its link did not change. A new link is still checked.
        same_link = {
            **trip_input(ids),
            "title": "Science fair team",
            "learnerIds": [ids["learner"], "m66-lrn-2"],
            "occasionKind": "event",
            "sourceRefId": src["event"],
        }
        headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())}
        edited = client.patch(f"{API}trips/{ev_trip['id']}", json=same_link, headers=headers)
        assert edited.status_code == 200, edited.text
        headers["Idempotency-Key"] = str(uuid4())
        other_link = {**same_link, "sourceRefId": src["event_b"]}
        assert client.patch(f"{API}trips/{ev_trip['id']}", json=other_link, headers=headers).status_code == 403
        assert client.get(f"{API}trips/{ev_trip['id']}/occasion-sync").json()["sourceAvailable"] is False
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = :t AND module_id = 'M64'"),
                {"t": TENANT_A},
            )

        # 8. Missing source read right refused (403): revoke m64.events.read while keeping m66.trips.manage.
        with trips_db.begin() as conn:
            mgr_roles = list(
                conn.scalars(
                    text(
                        "SELECT role_id FROM role_permissions "
                        "WHERE tenant_id = :t AND permission_code = 'm64.events.read'"
                    ),
                    {"t": TENANT_A},
                )
            )
            for rid in mgr_roles:
                revoke_role_permission(conn, TENANT_A, str(rid), "m64.events.read")
        try:
            no_right = client.get(f"{API}trips/occasion-prefill", params={"kind": "event", "sourceId": src["event"]})
            assert no_right.status_code == 403
        finally:
            with trips_db.begin() as conn:
                for rid in mgr_roles:
                    grant_role_permission(conn, TENANT_A, str(rid), "m64.events.read")
        assert iso(datetime.now(UTC)).endswith("Z")
    finally:
        with trips_db.begin() as conn:
            _cleanup_occasion_sources(conn)
