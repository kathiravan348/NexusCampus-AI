"""The dashboards of the campus modules (NEX-863): the campuses of the right, and nothing about health."""

from base64 import b64encode
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, insert, select, text

from nexus.modules.m13.models import Learner
from nexus.modules.m53.models import BedAllocation, HostelBlock, HostelRoom, OutPass
from nexus.modules.m54.models import DailyMenu, MealPlan, PosSale, PosSaleRefund, PreOrder
from nexus.modules.m55.models import ShopOrder, ShopSale
from nexus.modules.m64.models import CampusEvent, EventRegistration
from nexus.modules.m66.models import Trip, TripConsent, TripLearner, TripVersion
from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, School, provision, set_up
from tests.db.first_year.test_module_figures import shown
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.fake_keycloak import FakeKeycloak

RIGHTS = ["m52.transport.manage", "m53.hostel.manage", "m53.outpass.approve", "m54.menu.manage", "m55.store.manage"]
RIGHTS += ["m64.events.manage", "m66.trips.manage"]
READS = ["m52.transport.read", "m53.hostel.read", "m54.menu.read", "m55.store.read", "m64.events.read"]
MODULES = ("M52", "M53", "M54", "M55", "M64", "M66")
DAY = timedelta(days=1)
#: Has the shape of a sealed value and holds nothing.
SEALED = f"v1:1:{b64encode(b'vault:v1:' + b'A' * 80).decode()}:{b64encode(bytes(30)).decode()}"


def fill(conn: Connection, s: School, ids: dict[str, str]) -> None:
    def add(model: Any, **values: Any) -> None:
        stamps = {name: now for name in ("created_at", "updated_at") if name in model.__table__.c}
        conn.execute(insert(model).values(tenant_id=s.tenant, **stamps, **values))

    now, staff = datetime.now(UTC), ids["head"]
    campus: dict[str, Any] = {"campus_id": ids["campus"]}
    money: dict[str, Any] = {"total": 0, "currency": "INR"}
    person = conn.scalar(select(Learner.person_id).where(Learner.id == ids["a"]))
    add(HostelBlock, id="cf-b", name="Block", gender="mixed", active=True, **campus)
    for n, active in enumerate((True, False)):
        add(HostelRoom, id=f"cf-r{n}", block_id="cf-b", number=str(n), floor=0, beds=3, accessible=False, active=active)
    stay = {"room_id": "cf-r0", "from_date": TODAY, "status": "active", "allocated_by_staff_profile_id": staff}
    out: dict[str, Any] = {"reason": SEALED, "collector_kind": "staff", "leave_at": now - DAY}
    done = {"decided_by_staff_profile_id": staff, "decided_at": now - DAY}
    for n, who in enumerate("ab"):
        add(BedAllocation, id=f"cf-a{n}", learner_id=ids[who], bed_number=n + 1, **stay)
        add(OutPass, id=f"cf-q{n}", learner_id=ids[who], status="requested", return_by=now + DAY, **out)
    for n, back in enumerate((-1, 60)):  # one should be back, one has time
        due = now + timedelta(minutes=back)
        add(OutPass, id=f"cf-o{n}", learner_id=ids["a"], status="out", return_by=due, left_at=now - DAY, **done, **out)
    add(DailyMenu, id="cf-m", date=TODAY, service="lunch", **campus)
    for n, status in enumerate(("placed", "collected", "refused_allergy")):
        add(PreOrder, id=f"cf-p{n}", learner_id=ids["a"], daily_menu_id="cf-m", status=status,
            placed_by_person_id=person)  # fmt: skip
    for n, end in enumerate((TODAY + DAY, TODAY - DAY)):
        add(MealPlan, id=f"cf-l{n}", learner_id=ids["a"], name="Lunch", services=["lunch"], starts_on=TODAY - 9 * DAY,
            ends_on=end, price=1, currency="INR", status="active")  # fmt: skip
    till: dict[str, Any] = {"payment": "cash", "recorded_by_staff_profile_id": staff, **campus, **money}
    for n, at in enumerate((now, now, now - 3 * DAY)):
        add(PosSale, id=f"cf-s{n}", buyer_kind="guest", at=at, client_id=uuid4(), **till)
        add(ShopSale, id=f"cf-h{n}", kind="sale", at=at, client_id=uuid4(), **till)
    add(PosSaleRefund, id="cf-v", pos_sale_id="cf-s0", kind="void", reason="other", at=now,
        recorded_by_staff_profile_id=staff, **money)  # fmt: skip
    for n, status in enumerate(("placed", "paid", "ready", "ready")):
        add(ShopOrder, id=f"cf-d{n}", placed_by_person_id=person, status=status, payment="cash_on_collection",
            **campus, **money)  # fmt: skip
    party: dict[str, Any] = {"title": "Day", "kind": "other", "venue": "Hall", "audiences": ["staff"]}
    party |= {"created_by_staff_profile_id": staff}
    for n, (days, status) in enumerate(((3, "published"), (30, "published"), (3, "draft"))):
        start = now + days * DAY
        add(CampusEvent, id=f"cf-e{n}", starts_at=start, ends_at=start + DAY, status=status, **party, **campus)
    for n, status in enumerate(("registered", "cancelled")):
        add(EventRegistration, id=f"cf-g{n}", event_id="cf-e1", attendee_kind="staff", attendee_ref_id=staff,
            status=status, ticket_count=1, payment="free")  # fmt: skip
    for n, (status, days) in enumerate((("open_for_consent", 5), ("confirmed", 40), ("running", -1))):
        add(Trip, id=f"cf-t{n}", title="Zoo", leader_staff_profile_id=staff, current_version=1, status=status,
            occasion_kind="trip", **campus)  # fmt: skip
        plan = [{"at": "2027-01-01T09:00:00Z", "place": "Zoo", "activity": "Visit"}]
        start = now + days * DAY
        add(TripVersion, id=f"cf-w{n}", trip_id=f"cf-t{n}", version=1, departs_at=start, returns_at=start + 3 * DAY,
            destination="Zoo", itinerary=plan, overnight=True, cost_per_learner=0, currency="INR")  # fmt: skip
        for position, who in enumerate("ab"):
            add(TripLearner, trip_id=f"cf-t{n}", position=position, learner_id=ids[who])
    add(TripConsent, id="cf-y", trip_id="cf-t0", trip_version=1, learner_id=ids["a"], guardian_person_id=person,
        decision="given", medical_note_shared=False, at=now, signature_method="portal_click")  # fmt: skip


def test_campus_dashboards(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    role: dict[str, Any] = {"allowedScopeKinds": ["institution", "campus"]}
    office = s.post("roles", {"name": "Campus", "permissions": RIGHTS, **role})["id"]
    plain = s.post("roles", {"name": "Plain", "permissions": READS, **role})["id"]
    reader(s, "main", "campus", ids["campus"], office)
    reader(s, "north", "campus", north, office)
    reader(s, "plain", "institution", s.id, plain)
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
                "FROM unnest(CAST(:m AS text[])) m ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
            ),
            {"t": s.tenant, "m": [*MODULES]},
        )
        fill(conn, s, ids)
    engine.dispose()

    s.enter("main")
    assert shown(client, "M52") == {"tripsToday": 0, "tripsRunning": 0, "tripsDelayed": 0, "tripsNoTaker": 0}
    assert shown(client, "M53") == {"bedsInUse": 2, "bedsFree": 1, "outPassesToDecide": 2, "boardersLate": 1}
    assert shown(client, "M54") == {"mealsOrdered": 1, "canteenSales": 1, "mealPlansActive": 1}
    assert shown(client, "M55") == {"shopToPrepare": 1, "shopToCollect": 2, "shopSales": 2}
    assert shown(client, "M64") == {"eventsSoon": 1, "eventRegistrations": 1, "eventsDraft": 1}
    assert shown(client, "M66") == {"outingsNow": 1, "outingsSoon": 1, "consentsOpen": 1}
    s.enter("north")
    for module in MODULES:
        found = shown(client, module)
        assert found and not any(found.values()), module
    s.enter("plain")
    assert not any(shown(client, module) for module in MODULES)
