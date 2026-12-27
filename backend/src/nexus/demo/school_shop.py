"""The school shop (M55, NEX-911): uniform, books and pens; orders before each year and sales over the counter."""

from datetime import date, datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import RUPEE, Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.purse import Purse
from nexus.demo.structure import Tables

#: Orders placed around the start of a year, and on a usual week after that.
AT_THE_START, A_WEEK = 260, 6


class Shop:
    def __init__(self, kit: Kit, purse: Purse) -> None:
        self.kit, self.purse, self.random = kit, purse, kit.random("shop")
        #: Variant → its price in paise and the levels that need it.
        self.kinds: dict[str, tuple[int, tuple[str, ...]]] = {}
        self.products()
        self.orders()
        self.counter()

    def products(self) -> None:
        kit, made = self.kit, at(self.kit.start - timedelta(30), 10, 0)
        for number, one in enumerate(kit.plan.products, 1):
            id_ = f"shp-{kit.school.short}-{number:02d}"
            kit.add(
                "shop_products",
                id=id_,
                campus_id=kit.school.campus_id,
                name=one.name,
                category=one.category,
                grade_levels=list(one.levels),
                active=True,
                created_at=made,
                updated_at=made,
            )
            for label, sku, price in one.kinds:
                variant = f"shv-{kit.school.short}-{sku}".lower()
                self.kinds[variant] = (price * RUPEE, one.levels)
                kit.add(
                    "shop_variants",
                    id=variant,
                    product_id=id_,
                    label=label,
                    sku=sku,
                    price=price * RUPEE,
                    currency="INR",
                    stock_item_id=None,
                    active=True,
                )

    def basket(self, level: str, most: int) -> list[tuple[str, int]]:
        fits = [id_ for id_, (_, levels) in self.kinds.items() if not levels or level in levels]
        chosen = self.random.sample(fits, min(len(fits), self.random.randint(1, most)))
        return [(id_, self.random.choice((1, 1, 2))) for id_ in chosen]

    def orders(self) -> None:
        kit, rng = self.kit, self.random
        found: list[tuple[date, Learner, str]] = []
        for year in kit.years:
            here = [(one, place.level.code) for one, place in kit.here[year.index]]
            for one, level in rng.sample(here, min(len(here), kit.school.sized(AT_THE_START))):
                found.append((year.starts_on - timedelta(rng.randint(-10, 14)), one, level))
            weeks = (min(year.ends_on, kit.today) - year.starts_on).days // 7
            for one, level in rng.sample(here, min(len(here), kit.school.sized(A_WEEK * weeks))):
                found.append((year.starts_on + timedelta(rng.randint(0, weeks * 7)), one, level))
            found += [(kit.today - timedelta(n), one, kit.place(one, year).level.code)  # type: ignore[union-attr]
                      for n, one in enumerate(kit.focus, 1) if year is kit.years[-1]]  # fmt: skip
        for day, one, level in sorted(found, key=lambda x: (x[0], x[1].id)):
            if kit.start <= day < kit.today:
                self.order(day, one, level)

    def order(self, day: date, one: Learner, level: str) -> None:
        kit, rng = self.kit, self.random
        id_, asked = kit.next_id("sho", "shop_orders"), at(day, rng.randint(18, 21), rng.randint(0, 59))
        fetched = at(kit.duty.workday(day + timedelta(rng.randint(2, 6))), 15, rng.randint(0, 59))
        age = (kit.today - day).days
        state = "collected" if fetched.date() < kit.today else "placed" if age < 3 else "ready"
        if rng.random() < 0.03:
            state = "cancelled"
        if state == "placed" and rng.random() < 0.5:
            state = "paid"
        payment = "online" if rng.random() < 0.85 else "cash_on_collection"
        lines = self.basket(level, 4)
        paid_online = payment == "online" and state in ("paid", "ready", "collected")
        kit.add(
            "shop_orders",
            id=id_,
            campus_id=kit.school.campus_id,
            learner_id=one.id,
            placed_by_person_id=one.home.guardians[0].id,
            total=sum(self.kinds[variant][0] * count for variant, count in lines),
            currency="INR",
            status=state,
            payment=payment,
            provider_reference=f"demo-shop-{id_[-6:]}" if paid_online else None,
            collected_at=fetched if state == "collected" else None,
            created_at=asked,
            updated_at=fetched if state == "collected" else asked,
        )
        self.lines("shop_order_lines", "order_id", id_, lines)

    def lines(self, table: str, key: str, id_: str, lines: list[tuple[str, int]]) -> None:
        for position, (variant, count) in enumerate(lines):
            self.kit.add(
                table,
                **{key: id_},
                position=position,
                variant_id=variant,
                quantity=count,
                unit_price=self.kinds[variant][0],
            )

    def counter(self) -> None:
        """Pens and notebooks in the break; now and then something is brought back."""
        kit, rng = self.kit, self.random
        for year, day in kit.days:
            for one, place in rng.sample(kit.here[year.index], rng.randint(2, 7)):
                cheap = [x for x in self.basket(place.level.code, 5) if self.kinds[x[0]][0] <= 150 * RUPEE]
                when = at(day, 10, 31) + timedelta(seconds=rng.randint(0, 800))
                if not cheap or one.joined_on > day:
                    continue
                sale = self.sale(one, when, cheap, "sale", None)
                if rng.random() < 0.01:
                    back = [(variant, -count) for variant, count in cheap[:1]]
                    self.sale(one, when + timedelta(hours=3), back, "return", sale)

    def sale(self, one: Learner, when: datetime, lines: list[tuple[str, int]], kind: str, of: str | None) -> str:
        kit, id_ = self.kit, self.kit.next_id("shs", "shop_sales")
        total = sum(self.kinds[variant][0] * count for variant, count in lines)
        seller = kit.duty.first(kit.plan.office, when.date()).id
        pay = self.purse.spend if kind == "sale" else self.purse.refund
        kit.add(
            "shop_sales",
            id=id_,
            campus_id=kit.school.campus_id,
            kind=kind,
            returns_sale_id=of,
            total=total,
            currency="INR",
            payment="wallet",
            wallet_entry_id=pay(one, when, abs(total), "M55", id_, seller),
            at=when,
            client_id=stamp(id_),
            device_id="till-shop",
            recorded_by_staff_profile_id=seller,
        )
        self.lines("shop_sale_lines", "sale_id", id_, lines)
        return id_

    def tables(self) -> Tables:
        names = ("products", "variants", "orders", "order_lines", "sales", "sale_lines")
        return self.kit.tables(*(f"shop_{name}" for name in names))
