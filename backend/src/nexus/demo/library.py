"""The library (M39, NEX-911): books, copies, loans played day by day, reservations and fines."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import RUPEE, Kit, stamp
from nexus.demo.names import MEN, WOMEN, with_initial
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Row, Tables

LOAN_DAYS = 14
#: Rupees for each day a book is late, after two free days.
FINE, FREE = 1, 2


class Library:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.plan, self.random = kit, kit.plan, kit.random("library")
        self.copies: list[Row] = []
        self.books()
        #: Copy → the open loan.
        self.out: dict[str, Row] = {}
        self.back: dict[date, list[Row]] = {}
        self.free = list(range(len(self.copies)))
        for year, day in kit.days:
            self.returns(day)
            readers = kit.of_age(year, self.plan.borrow_from)
            count = round(self.random.gauss(self.plan.loans_a_day, self.plan.loans_a_day / 5))
            chosen = [learner_profile(one) for one in self.random.sample(readers, min(len(readers), max(0, count)))]
            chosen += [learner_profile(one) for one in kit.focus if one in readers and self.random.random() < 0.06]
            for profile in dict.fromkeys(chosen):
                self.lend(day, profile, "learner")
            if self.random.random() < 0.8:
                self.lend(day, self.random.choice([s for s in kit.community.staff if s.is_here(day)]).id, "staff")
        self.finish()
        self.holds()

    def books(self) -> None:
        kit, rng = self.kit, self.random
        titles = [
            (form.format(topic), topic, shelf, "en") for topic, shelf in self.plan.topics for form in self.plan.forms
        ]
        titles += [(title, topic, shelf, "ta") for title, topic, shelf in self.plan.tamil_books]
        written = at(kit.start, 9, 0)
        for title, topic, shelf, language in titles:
            writer = with_initial(rng.choice((*MEN, *WOMEN)), rng.choice(MEN), tamil=language == "ta")
            book = kit.add(
                "catalogue_records",
                id=kit.next_id("lcr", "catalogue_records"),
                institution_id=kit.school.institution_id,
                kind="book",
                title=title,
                authors=[writer],
                isbn=None,
                publisher=rng.choice(("Vaigai Book House", "Kurinji Publishers", "Learning Tree Press", None)),
                year=rng.randint(kit.start.year - 18, kit.start.year - 1),
                language=language,
                subjects=[topic],
                classification=shelf,
                summary=f"{topic}: for young readers and for work in class.",
                digital_access=None,
                source="manual",
                confirmed_by_staff_profile_id=None,
                created_at=written,
                updated_at=written,
            )
            price = rng.randint(9, 45) * 10 * RUPEE
            for _ in range(kit.school.sized(rng.choice((1, 2, 2, 3, 3, 4, 6)))):
                number = len(self.copies) + 1
                self.copies.append(
                    {
                        "id": f"lcp-{kit.school.short}-{number:05d}",
                        "tenant_id": kit.school.tenant_id,
                        "record_id": book,
                        "barcode": f"{kit.school.short.upper()}-B{number:05d}",
                        "campus_id": kit.school.campus_id,
                        "shelf": f"{shelf} / {rng.randint(1, 6)}",
                        "status": "available",
                        "acquired_on": kit.start - timedelta(rng.randint(30, 3000)),
                        "price": price,
                        "currency": "INR",
                    }
                )

    def lend(self, day: date, borrower: str, kind: str) -> None:
        rng, kit = self.random, self.kit
        number = self.free.pop(rng.randrange(len(self.free)))
        copy, id_ = self.copies[number], kit.next_id("lln", "loans")
        keeper = kit.duty.first(self.plan.librarian, day).id
        row: Row = {
            "id": id_,
            "copy_id": copy["id"],
            "borrower_profile_id": borrower,
            "borrower_kind": kind,
            "issued_at": at(day, rng.randint(10, 15), rng.randint(0, 59)),
            "due_on": day + timedelta(LOAN_DAYS),
            "renewals": 0,
            "status": "active",
            "returned_at": None,
            "issued_by_staff_profile_id": keeper,
            "client_id": stamp(id_),
        }
        kept = round(rng.triangular(2, 21, 11))
        if kept > LOAN_DAYS and rng.random() < 0.6:
            row |= {"renewals": 1, "due_on": day + timedelta(2 * LOAN_DAYS)}
        if rng.random() < 0.03:
            kept += rng.randint(10, 60)
        kit.add("loans", **row)
        row = kit.rows["loans"][-1]
        self.out[copy["id"]] = row | {"number": number}
        self.back.setdefault(day + timedelta(kept), []).append(row)
        row["_number"] = number

    def returns(self, day: date) -> None:
        for due in [d for d in self.back if d <= day]:
            for row in self.back.pop(due):
                rng, number = self.random, row["_number"]
                late = (day - row["due_on"]).days
                if rng.random() < 0.003:
                    row["status"] = "lost"
                    self.copies[number]["status"] = "lost"
                    self.fine(row, day, "lost", self.copies[number]["price"])
                    continue
                row |= {"status": "returned", "returned_at": at(day, rng.randint(9, 15), rng.randint(0, 59))}
                self.free.append(number)
                if late > FREE and row["borrower_kind"] == "learner":
                    self.fine(row, day, "overdue", (late - FREE) * FINE * RUPEE)

    def fine(self, loan: Row, day: date, reason: str, amount: int) -> None:
        kit, rng = self.kit, self.random
        id_ = kit.next_id("lfn", "library_fines")
        recent = (kit.today - day).days < 20
        state = "open" if recent and rng.random() < 0.7 else "waived" if rng.random() < 0.08 else "paid"
        kit.add(
            "library_fines",
            id=id_,
            loan_id=loan["id"],
            borrower_profile_id=loan["borrower_profile_id"],
            reason=reason,
            amount=amount,
            currency="INR",
            status=state,
            fee_invoice_id=None,
            desk_receipt_number=f"LIB-{id_[-5:]}" if state == "paid" else None,
            waived_by_staff_profile_id=kit.duty.first(self.plan.librarian, day).id if state == "waived" else None,
            waive_reason="The learner was ill." if state == "waived" else None,
        )

    def finish(self) -> None:
        for row in self.kit.rows["loans"]:
            number = row.pop("_number")
            if row["status"] == "active":
                row["status"] = "overdue" if row["due_on"] < self.kit.today else "active"
                self.copies[number]["status"] = "on_loan"
        for number in self.random.sample(self.free, self.kit.school.sized(14)):
            self.copies[number]["status"] = "withdrawn" if number % 2 else "in_repair"

    def holds(self) -> None:
        """Books that several people wait for; one of them lies ready at the desk."""
        kit, rng = self.kit, self.random
        by_book: dict[str, list[Row]] = {}
        for copy in self.copies:
            by_book.setdefault(copy["record_id"], []).append(copy)
        wanted = [book for book, copies in by_book.items() if all(copy["status"] == "on_loan" for copy in copies)]
        readers = [learner_profile(one) for one in kit.of_age(kit.years[-1], self.plan.borrow_from)]
        for book in wanted[:12]:
            for position, reader in enumerate(rng.sample(readers, rng.randint(1, 3)), 1):
                placed = at(kit.today - timedelta(rng.randint(1, 4) + 3 - position), 12, rng.randint(0, 59))
                self.hold(book, reader, position, "waiting", placed)
        for copy in [copy for copy in self.copies if copy["status"] == "available"][:: max(1, len(self.copies) // 5)]:
            copy["status"] = "on_hold"
            self.hold(copy["record_id"], rng.choice(readers), 1, "ready", at(kit.today - timedelta(6), 11, 0))

    def hold(self, book: str, reader: str, position: int, status: str, placed: object) -> None:
        kit = self.kit
        kit.add(
            "holds",
            id=kit.next_id("lhd", "holds"),
            record_id=book,
            borrower_profile_id=reader,
            placed_at=placed,
            position=position,
            status=status,
            ready_until=at(kit.today + timedelta(3), 16, 0) if status == "ready" else None,
        )

    def tables(self) -> Tables:
        first = self.kit.tables("catalogue_records")
        return [*first, ("library_copies", self.copies), *self.kit.tables("loans", "holds", "library_fines")]
