"""Campus cards and the money on them (M56, NEX-911). The other generators say what was spent; the wallets are played
afterwards, each in the order of time, and are topped up before they run empty."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import RUPEE, Kit, digits, stamp
from nexus.demo.people import Learner
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables

TOP_UPS = (200, 300, 500, 500, 1000)
#: Days of taps at the door that are shown.
TAP_DAYS = 12


@dataclass(frozen=True)
class Move:
    id: str
    at: datetime
    kind: str
    amount: int
    module: str
    source: str
    staff: str | None


class Purse:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("purse")
        self.moves: dict[str, list[Move]] = defaultdict(list)
        self.owner: dict[str, Learner] = {}
        self.count = 0

    def _move(self, one: Learner, when: datetime, kind: str, paise: int, module: str, source: str, by: str) -> str:
        self.count += 1
        id_ = f"wle-{self.kit.school.short}-s{self.count:06d}"
        self.owner[one.id] = one
        self.moves[one.id].append(Move(id_, when, kind, paise, module, source, by))
        return id_

    def spend(self, one: Learner, when: datetime, paise: int, module: str, source: str, by: str) -> str:
        """Returns the id of the entry, which the sale needs."""
        return self._move(one, when, "purchase", -paise, module, source, by)

    def refund(self, one: Learner, when: datetime, paise: int, module: str, source: str, by: str) -> str:
        return self._move(one, when, "refund", paise, module, source, by)

    def play(self) -> None:
        kit, rng = self.kit, self.random
        for one in [learner for learner, _ in kit.here[kit.years[-1].index]]:
            self.owner.setdefault(one.id, one)
        for number, key in enumerate(sorted(self.owner), 1):
            one, wallet = self.owner[key], f"wlt-{kit.school.short}-{number:05d}"
            guardian, balance, last = one.home.guardians[0], 0, at(kit.start, 8, 0)
            state = "closed" if one.status != "enrolled" else "frozen" if rng.random() < 0.006 else "active"
            entries = []
            for move in sorted(self.moves[key], key=lambda m: m.at):
                if balance + move.amount < 0:
                    amount = max(rng.choice(TOP_UPS) * RUPEE, -move.amount - balance)
                    when = max(last + timedelta(seconds=30), move.at - timedelta(minutes=rng.randint(30, 900)))
                    when = min(when, move.at - timedelta(seconds=1))
                    balance += amount
                    entries.append(self.top_up(wallet, guardian.id, amount, balance, when))
                balance += move.amount
                last = move.at
                entries.append(
                    {
                        "id": move.id,
                        "wallet_id": wallet,
                        "kind": move.kind,
                        "amount": move.amount,
                        "balance_after": balance,
                        "source_module": move.module,
                        "source_ref_id": move.source,
                        "at": move.at,
                        "recorded_by_staff_profile_id": move.staff,
                    }
                )
            if state == "closed" and balance:
                last = max(last, at(one.left_on or kit.today, 15, 0))
                entries.append(self.given_back(wallet, balance, last))
            kit.add(
                "wallets",
                id=wallet,
                holder_kind="learner",
                holder_ref_id=learner_profile(one),
                currency="INR",
                status=state,
                low_balance_alert=100 * RUPEE if rng.random() < 0.5 else None,
                updated_at=last,
            )
            for entry in entries:
                kit.add("wallet_entries", currency="INR", **entry)
            if state == "active" and (one in kit.focus or rng.random() < 0.25):
                kit.add(
                    "spending_limits",
                    id=f"spl-{kit.school.short}-{number:05d}",
                    wallet_id=wallet,
                    set_by_guardian_person_id=guardian.id,
                    daily_limit=rng.choice((60, 80, 100)) * RUPEE,
                    weekly_limit=rng.choice((300, 400, 500)) * RUPEE,
                    currency="INR",
                    blocked_categories=rng.choice(([], [], ["events"], ["store"])),
                    updated_at=last,
                )
        self.waiting()
        self.cards()

    def given_back(self, wallet: str, balance: int, when: datetime) -> dict[str, object]:
        """What is left on the card of a learner who leaves goes back to the family."""
        self.count += 1
        return {
            "id": f"wle-{self.kit.school.short}-s{self.count:06d}",
            "wallet_id": wallet,
            "kind": "adjustment",
            "amount": -balance,
            "balance_after": 0,
            "source_module": None,
            "source_ref_id": None,
            "at": when,
            "recorded_by_staff_profile_id": self.kit.duty.first(self.kit.plan.office, when.date()).id,
        }

    def top_up(self, wallet: str, payer: str, amount: int, balance: int, when: datetime) -> dict[str, object]:
        kit = self.kit
        number = len(kit.rows["top_ups"]) + 1
        entry = f"wle-{kit.school.short}-t{number:06d}"
        self._top_up(number, wallet, payer, amount, when, "succeeded", entry)
        return {
            "id": entry,
            "wallet_id": wallet,
            "kind": "top_up",
            "amount": amount,
            "balance_after": balance,
            "source_module": None,
            "source_ref_id": None,
            "at": when,
            "recorded_by_staff_profile_id": None,
        }

    def _top_up(
        self, number: int, wallet: str, payer: str, amount: int, when: datetime, status: str, entry: str | None
    ) -> None:
        self.kit.add(
            "top_ups",
            id=f"tpu-{self.kit.school.short}-{number:06d}",
            wallet_id=wallet,
            amount=amount,
            currency="INR",
            payer_person_id=payer,
            provider="demo",
            provider_reference=f"demo-card-{number:06d}",
            status=status,
            wallet_entry_id=entry,
            created_at=when,
            updated_at=when,
        )

    def waiting(self) -> None:
        """A few payments of yesterday that failed or are not through yet."""
        kit, rng = self.kit, self.random
        active = [row for row in kit.rows["wallets"] if row["status"] == "active"]
        for row in rng.sample(active, min(7, len(active))):
            one = next(x for x in self.owner.values() if learner_profile(x) == row["holder_ref_id"])
            when = at(kit.today - timedelta(1), rng.randint(17, 21), rng.randint(0, 59))
            status = rng.choice(("pending", "failed"))
            number = len(kit.rows["top_ups"]) + 1
            self._top_up(number, row["id"], one.home.guardians[0].id, 50000, when, status, None)

    def cards(self) -> None:
        kit, rng = self.kit, self.random
        year = kit.years[-1]
        holders = [("learner", learner_profile(one)) for one, _ in kit.here[year.index] if one.status == "enrolled"]
        holders += [("staff", one.id) for one in kit.community.staff]
        issued, expires = max(kit.start, year.starts_on), year.ends_on + timedelta(60)
        cards: list[tuple[str, str]] = []

        def card(kind: str, ref: str, status: str) -> None:
            id_ = kit.next_id("crd", "campus_cards")
            made = at(issued, 9, 0)
            kit.add(
                "campus_cards",
                id=id_,
                holder_kind=kind,
                holder_ref_id=ref,
                card_number_last4=digits(id_, 4),
                form="physical",
                status=status,
                issued_on=issued,
                expires_on=expires,
                created_at=made,
                updated_at=made,
            )
            cards.append((id_, status))

        for kind, ref in holders:
            if rng.random() < 0.02:
                card(kind, ref, rng.choice(("lost", "lost", "blocked")))
            card(kind, ref, "active")
        for _, day in kit.days[-TAP_DAYS:]:
            for id_, status in cards:
                if rng.random() < (0.93 if status == "active" else 0.02):
                    row = kit.next_id("tap", "access_taps")
                    kit.add(
                        "access_taps",
                        id=row,
                        card_id=id_,
                        reader_id="reader-main-gate",
                        at=at(day, 8, 20) + timedelta(seconds=rng.randint(0, 2300)),
                        result="granted" if status == "active" else "denied",
                        denied_reason=None if status == "active" else "card_blocked",
                        client_id=stamp(row),
                    )
        kit.rows["access_taps"].sort(key=lambda row: row["at"])

    def tables(self) -> Tables:
        return self.kit.tables("wallets", "wallet_entries", "top_ups", "spending_limits", "campus_cards", "access_taps")
