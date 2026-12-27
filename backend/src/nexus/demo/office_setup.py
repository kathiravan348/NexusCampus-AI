"""Use of the plan (M05), messages (M07), imports (M09) and reports (M74), NEX-912."""

from calendar import monthrange
from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import INDIA
from nexus.demo.kit import Kit
from nexus.demo.structure import Tables

ENGLISH = "en-IN"
#: Event, subject of the e-mail, text.
TEMPLATES = (
    (
        "m02.user.invited",
        "You are invited to {institution}",
        "Hello {name}, {institution} has invited you to sign in. The invitation expires on {expiresAt, date, medium}.",
    ),
    (
        "m06.consent.requested",
        "Consent needed for {learner}",
        "Hello {name}, please review and answer the consent request for {learner}.",
    ),
    ("m07.announcement.published", "New announcement: {title}", "{institution} posted a new announcement: {title}."),
)
IMPORTS = (("learner", "learners.xlsx", 0), ("staff", "staff.xlsx", 0), ("guardian", "guardians.csv", 2))
COLUMNS = (("Full Name", "legalName", "trim"), ("Email", "email", "lower"), ("Mobile", "phone", "trim"))
SMS_A_MONTH, GIGABYTE = 4_200, 1024**3


class OfficeSetup:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random, self.short = kit, kit.random("setup"), kit.school.short
        self.begun = at(kit.years[0].starts_on, 9)
        self.head = kit.duty.head
        self.plan_use()
        self.messages()
        self.imports()
        self.reports()

    def plan_use(self) -> None:
        kit, today = self.kit, self.kit.today
        first = datetime(today.year, today.month, 1, tzinfo=INDIA)
        last = first + timedelta(days=monthrange(today.year, today.month)[1])
        share = today.day / 30
        here = sum(one.status == "enrolled" for one, _ in kit.here[kit.years[-1].index])
        for metric, used, limit in (
            ("learners", here, None),
            ("staff", len(kit.community.staff), None),
            ("storage_bytes", 38 * GIGABYTE, 500 * GIGABYTE),
            ("ai_credits", 0, 5_000),
            ("sms", int(SMS_A_MONTH * share), 20_000),
            ("email", int(3 * SMS_A_MONTH * share), None),
        ):
            kit.add("usage_meters", metric=metric, period_start=first, period_end=last, used=used, limit=limit)

    def messages(self) -> None:
        kit, rng, short = self.kit, self.random, self.short
        for event, subject, body in TEMPLATES:
            for channel in ("email", "in_app"):
                code = event.removeprefix("m0").replace(".", "-").lower()
                kit.add(
                    "notification_templates",
                    id=f"ntp-{short}-{code}-{channel}",
                    event_type=event,
                    channel=channel,
                    locale=ENGLISH,
                    subject=subject if channel == "email" else None,
                    body=body,
                    version=1,
                    enabled=True,
                    updated_at=self.begun,
                )
        news = f"ntp-{short}-7-announcement-published"
        families = [one.home for one, _ in kit.here[kit.years[-1].index] if one.status == "enrolled"]
        for _, day in kit.days[-60::12]:
            for home in rng.sample(families, min(len(families), 120)):
                adult, channel = home.guardians[0], rng.choice(("email", "in_app"))
                queued = at(day, 16, rng.randint(0, 20))
                failed, off = channel == "email" and adult.email is None, rng.random() < 0.02
                status = "failed" if failed else "suppressed" if off else "delivered"
                kit.add(
                    "notification_deliveries",
                    id=kit.next_id("ndl", "notification_deliveries"),
                    template_id=f"{news}-{channel}",
                    recipient_person_id=adult.id,
                    channel=channel,
                    status=status,
                    reason="no_address" if failed else "preference_off" if off else None,
                    queued_at=queued,
                    sent_at=queued + timedelta(seconds=5) if status == "delivered" else None,
                )

    def imports(self) -> None:
        """The lists of the old system, taken over at the start."""
        kit, clerk = self.kit, self.kit.duty.first("OFFICE", self.kit.years[0].starts_on)
        counts = {"learner": len(kit.here[kit.years[0].index]), "staff": len(kit.community.staff),
                  "guardian": sum(len(home.guardians) for home in kit.community.homes)}  # fmt: skip
        for nth, (entity, file, wrong) in enumerate(IMPORTS, 1):
            made, total = self.begun - timedelta(days=12 - nth), counts[entity]
            job = kit.add(
                "import_jobs",
                id=f"imp-{self.short}-{nth}",
                entity=entity,
                file_name=file,
                source_format=file.rsplit(".", 1)[1],
                template_version=1,
                status="completed",
                total_rows=total,
                valid_rows=total - wrong,
                error_rows=wrong,
                created_by_staff_profile_id=clerk.id,
                rollback_until=made + timedelta(days=7),
                created_at=made,
                updated_at=made + timedelta(hours=1),
            )
            kit.add(
                "column_mappings",
                job_id=job,
                columns=[
                    {"sourceHeader": header, "target": target, "transform": how} for header, target, how in COLUMNS
                ],
            )
            for number in range(wrong):
                kit.add(
                    "import_row_issues",
                    id=f"{job}-issue-{number + 1}",
                    job_id=job,
                    row_number=57 + 300 * number,
                    column="Mobile",
                    severity="error",
                    code="invalid_phone",
                    message_key="m09.import.invalidPhone",
                )

    def reports(self) -> None:
        kit, short = self.kit, self.short
        accountant, made = kit.duty.first("ACCT", kit.today), at(kit.back(40), 10)
        since, office = (
            kit.back(22).isoformat(),
            [f"rol-{kit.school.tenant_id}-{key}" for key in ("owner", "admin", "accounts")],
        )
        shapes = (
            (
                "attendance",
                "Attendance day by day",
                "attendance_daily",
                ["date", "attendedCount", "learnerCount"],
                ["date"],
                ["attendedCount", "learnerCount"],
                "date",
            ),
            (
                "fees",
                "Fees by kind",
                "fee_collections",
                ["feeHead", "currency", "collectedMinor"],
                ["feeHead", "currency"],
                ["collectedMinor"],
                "feeHead",
            ),
        )
        for owner, tag in ((self.head.id, ""), (accountant.id, "-acct")):
            for code, name, dataset, columns, groups, sums, order in shapes:
                report = kit.add(
                    "report_definitions",
                    id=f"bir-{short}-{code}{tag}",
                    dataset_code=dataset,
                    columns=columns,
                    filters=[{"field": "date", "op": "gte", "value": since}],
                    group_by=groups,
                    aggregates=[{"field": one, "fn": "sum"} for one in sums],
                    sort=[{"field": order, "direction": "asc"}],
                    owner_staff_profile_id=owner,
                    name=name,
                    visibility="private" if tag else "shared",
                    shared_role_ids=[] if tag else office,
                    created_at=made,
                    updated_at=made,
                )
                kit.add(
                    "report_runs",
                    id=f"brn-{short}-{code}{tag}",
                    report_id=report,
                    requested_by_staff_profile_id=owner,
                    status="succeeded",
                    format="screen",
                    row_count=15 if code == "attendance" else 6,
                    started_at=made,
                    finished_at=made + timedelta(seconds=3),
                    created_at=made,
                )
        kit.add(
            "report_dashboards",
            id=f"bdb-{short}",
            owner_staff_profile_id=self.head.id,
            name="The school at a glance",
            tiles=[
                {
                    "id": f"btl-{short}-{n}",
                    "reportId": f"bir-{short}-{code}",
                    "chart": chart,
                    "x": 6 * n,
                    "y": 0,
                    "w": 6,
                    "h": 4,
                }
                for n, (code, chart) in enumerate((("attendance", "line"), ("fees", "bar")))
            ],
            embed_origins=[],
            visibility="shared",
            shared_role_ids=office,
            created_at=made,
            updated_at=made,
        )

    def tables(self) -> Tables:
        return self.kit.tables( "usage_meters", "notification_templates",
                               "notification_deliveries", "import_jobs", "column_mappings", "import_row_issues",
                               "report_definitions", "report_runs", "report_dashboards")  # fmt: skip
