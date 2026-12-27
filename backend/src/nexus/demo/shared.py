"""Rows that belong to no institution (NEX-912): a framework to judge quality by, and a return to the authorities.

Both are made up for the demo and marked so; no real authority asks for them in this form."""

from typing import Any

from nexus.demo.payroll import RULE_PACK

Row = dict[str, Any]
CHAPTERS = (("Teaching and learning", ("Goals of the lessons", "Marks and feedback")),
            ("People", ("Safety of the learners", "Training of the staff")),
            ("Running the institution", ("Money", "Buildings and equipment")))  # fmt: skip
TYPES = (("k12", "School", "SCHOOL"), ("ey", "Early years", "EARLY"), ("he", "Higher education", "HIGHER"),
         ("voc", "Vocational training", "VOCATIONAL"),
         ("tp", "Coaching", "COACHING"))  # fmt: skip


def _frame(type_: str, name: str, code: str) -> tuple[Row, list[Row]]:
    id_ = f"afw-demo-{code.lower()}"
    head = {"id": id_, "tenant_id": None, "code": f"DEMO-{code}", "name": f"{name}: quality review (demo)",
            "authority": "Demo council", "country": "IN", "institution_types": [type_], "version": "1",
            "status": "active", "demo": True}  # fmt: skip
    rows: list[Row] = []

    def add(number: str, title: str, parent: str | None, weight: int) -> str:
        key = f"acr-demo-{code.lower()}-{number.replace('.', '-')}"
        rows.append({"id": key, "framework_id": id_, "parent_id": parent, "code": number, "title": title,
                     "description": None, "weight": weight, "sort_order": len(rows) + 1})  # fmt: skip
        return key

    for n, (title, parts) in enumerate(CHAPTERS, 1):
        chapter = add(str(n), title, None, 30)
        for m, part in enumerate(parts, 1):
            add(f"{n}.{m}", part, chapter, 15)
    return head, rows


def _pack(type_: str, name: str, code: str) -> Row:
    fields = (
        ("institution_code", "Code of the institution", "M01"),
        ("enrolled_learner_count", "Number of learners", "M13"),
        ("learner_admission_date", "Date of admission", "M13"),
        ("staff_count", "Number of staff", "M47"),
    )
    return {
        "id": f"srp-demo-{code.lower()}",
        "code": f"IN-DEMO-{code}",
        "country_code": "IN",
        "name": f"{name}: yearly return (demo)",
        "authority": "Demo office of education",
        "version": 1,
        "effective_from": "2025-04-01",
        "effective_to": None,
        "institution_types": [type_],
        "fields": [
            {"key": key, "label": label, "required": True, "sourceModule": module} for key, label, module in fields
        ],
        "source": "demo",
        "demo": True,
    }


_FRAMES = {type_: _frame(type_, name, code) for type_, name, code in TYPES}
#: Type of institution → framework and its criteria that take evidence.
FRAMEWORK_OF = {
    type_: (head["id"], [row["id"] for row in rows if row["parent_id"]]) for type_, (head, rows) in _FRAMES.items()
}
PACK_OF = {type_: f"srp-demo-{code.lower()}" for type_, _, code in TYPES}
SHARED: tuple[tuple[str, list[Row]], ...] = (
    ("payroll_rule_packs", [dict(RULE_PACK)]),
    ("accreditation_frameworks", [head for head, _ in _FRAMES.values()]),
    ("accreditation_criteria", [row for _, rows in _FRAMES.values() for row in rows]),
    ("statutory_return_packs", [_pack(*one) for one in TYPES]),
)
