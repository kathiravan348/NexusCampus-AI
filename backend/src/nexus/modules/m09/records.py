"""Create only. Resolve all source identifiers within the importing staff member's institution."""

from datetime import date

from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m13.schemas import EnrolmentIn, LearnerIn
from nexus.modules.m13.writes import create_learner
from nexus.modules.m14.schemas import GuardianIn, NewGuardian
from nexus.modules.m14.writes import guardian, place
from nexus.modules.m15.models import ClassGroup, Program
from nexus.modules.m15.schemas import ClassGroupIn
from nexus.modules.m15.service import create_group
from nexus.modules.m18.billing import opening_invoice
from nexus.modules.m47.records import create_record
from nexus.modules.m47.schemas import StaffRecordIn

RIGHTS = {
    "learner": "m13.learner.manage",
    "guardian": "m14.family.manage",
    "enrolment": "m15.structure.manage",
    "staff": "m47.staff.manage",
    "fee_balance": "m18.fees.manage",
}


async def save_row(
    auth: Authorized, profile: RoleProfile, entity: str, v: dict[str, str], cipher: FieldCipher, key: str
) -> None:
    db = auth.ctx.db
    institution = profile.institution_id
    campus = profile.campus_id
    if entity == "enrolment":
        program = (
            await db.scalars(
                select(Program.id).where(
                    Program.institution_id == institution, func.lower(Program.code) == v["programCode"].lower()
                )
            )
        ).one()
        year = (
            await db.scalars(
                select(AcademicCalendar.id).where(
                    AcademicCalendar.institution_id == institution, AcademicCalendar.academic_year == v["academicYear"]
                )
            )
        ).one()
        await create_group(
            auth,
            ClassGroupIn.model_validate(
                dict(
                    campus_id=campus,
                    academic_year_id=year,
                    program_id=program,
                    year_level_id=None,
                    kind="section",
                    code=v["classCode"],
                    name=v["className"],
                    capacity=int(v["capacity"]) if v.get("capacity") else None,
                    homeroom_staff_profile_id=None,
                ),
                by_name=True,
            ),
        )
    elif entity == "staff":
        staff = (
            await db.scalars(
                select(RoleProfile.id)
                .join(Person, Person.id == RoleProfile.person_id)
                .where(
                    RoleProfile.institution_id == institution,
                    in_places(auth, "m09.import.manage", RoleProfile.institution_id, RoleProfile.campus_id),
                    RoleProfile.kind == "staff",
                    RoleProfile.status == "active",
                    func.lower(Person.email) == v["staffEmail"].lower(),
                )
            )
        ).one()
        data = StaffRecordIn.model_validate(
            dict(
                staff_profile_id=staff,
                employee_number=v["employeeNumber"],
                employment_type=v["employmentType"],
                start_date=v["startDate"],
                position_id=None,
                end_date=None,
                probation_ends_on=None,
                line_manager_staff_profile_id=None,
                status="onboarding",
            )
        )
        await create_record(auth, key, data.model_dump_json(by_alias=True).encode())
    elif entity == "learner":
        start = date.fromisoformat(v["admissionDate"])
        enrolment = None
        if v.get("classCode"):
            group = (
                await db.scalars(
                    select(ClassGroup)
                    .join(AcademicCalendar, AcademicCalendar.id == ClassGroup.academic_year_id)
                    .where(
                        ClassGroup.institution_id == institution,
                        in_places(auth, "m09.import.manage", ClassGroup.institution_id, ClassGroup.campus_id),
                        func.lower(ClassGroup.code) == v["classCode"].lower(),
                        AcademicCalendar.starts_on <= start,
                        AcademicCalendar.ends_on >= start,
                    )
                )
            ).one()
            campus = group.campus_id
            enrolment = EnrolmentIn(class_group_id=group.id, roll_number=None, effective_from=start)
        await create_learner(
            auth,
            LearnerIn(
                institution_id=institution,
                campus_id=campus,
                learner_number=v["learnerNumber"],
                legal_name=v["legalName"],
                preferred_name=None,
                phone=v.get("phone") or None,
                email=v.get("email") or None,
                date_of_birth=date.fromisoformat(v["dateOfBirth"]),
                admission_date=start,
                enrolment=enrolment,
                is_another_person=False,
            ),
        )
    elif entity == "guardian":
        learner = (
            await db.scalars(
                select(Learner.person_id).where(
                    Learner.institution_id == institution,
                    in_places(auth, "m09.import.manage", Learner.institution_id, Learner.campus_id),
                    func.lower(Learner.learner_number) == v["learnerNumber"].lower(),
                )
            )
        ).one()
        _, today = await place(auth, learner)
        person = NewGuardian(legal_name=v["legalName"], phone=v["phone"], email=v.get("email") or None)
        await guardian(
            auth,
            GuardianIn(
                learner_person_id=learner,
                guardian_person_id=None,
                new_guardian=person,
                kind="other",
                parental_responsibility=False,
                lives_with_learner=False,
                contact_priority=10,
                pickup_right="not_allowed",
                court_order_note=None,
                effective_from=today,
                effective_to=None,
            ),
            cipher,
        )
    elif entity == "fee_balance":
        owing = (
            await db.scalars(
                select(Learner).where(
                    Learner.institution_id == institution,
                    in_places(auth, "m09.import.manage", Learner.institution_id, Learner.campus_id),
                    func.lower(Learner.learner_number) == v["learnerNumber"].lower(),
                )
            )
        ).one()
        await opening_invoice(
            auth,
            owing,
            number=v["invoiceNumber"],
            head_code=v["feeHeadCode"],
            currency=v["currency"],
            amount=int(v["amountMinor"]),
            due_on=date.fromisoformat(v["dueOn"]),
        )
    else:
        raise ValueError("Unsupported destination")
