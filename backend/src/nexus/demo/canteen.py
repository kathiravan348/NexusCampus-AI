"""The canteen (M54, NEX-911): what is on the menu each day, what was sold and paid with the card, and orders ahead."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.kit import RUPEE, Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.purse import Purse
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables

#: Dishes of one meal on one day, and the school days ahead whose menu is out.
ON_THE_MENU, AHEAD = 5, 6
OPEN = {"lunch": (12, 15), "snack": (10, 32)}


class Canteen:
    def __init__(self, kit: Kit, purse: Purse, allergic: dict[str, tuple[str, ...]]) -> None:
        self.kit, self.plan, self.purse, self.random = kit, kit.plan, purse, kit.random("canteen")
        #: Learner → what they must not eat.
        self.allergic = allergic
        self.items = self.dishes()
        self.fans = {
            year.index: self.random.sample([one for one, _ in kit.here[year.index]], kit.school.learners // 3)
            for year in kit.years
        }
        self.lunch_plans()
        ahead = [
            (year, day)
            for year in kit.years
            for day in year.school_days()
            if kit.today <= day <= kit.today + timedelta(AHEAD + 4)
        ][:AHEAD]
        for year, day in [*kit.days, *ahead]:
            for service in OPEN:
                self.serve(year, day, service)

    def dishes(self) -> dict[str, int]:
        made = at(self.kit.start - timedelta(20), 11, 0)
        found = {}
        for number, dish in enumerate(self.plan.dishes, 1):
            id_ = f"mni-{self.kit.school.short}-{number:02d}"
            found[id_] = number - 1
            self.kit.add(
                "menu_items",
                id=id_,
                name=dish.name,
                category=dish.category,
                price=dish.price * RUPEE,
                currency="INR",
                allergen_tags=list(dish.allergens),
                diet_tags=list(dish.diets),
                active=True,
                created_at=made,
                updated_at=made,
            )
        return found

    def lunch_plans(self) -> None:
        for year in self.kit.years:
            if year.ends_on < self.kit.start:
                continue
            for one in self.random.sample([one for one, _ in self.kit.here[year.index]], self.plan.lunch_plans):
                over = year.ends_on < self.kit.today
                self.kit.add(
                    "meal_plans",
                    id=self.kit.next_id("mpl", "meal_plans"),
                    learner_id=one.id,
                    name="Lunch, whole year",
                    services=["lunch"],
                    starts_on=year.starts_on,
                    ends_on=year.ends_on,
                    price=9_500 * RUPEE,
                    currency="INR",
                    status="ended" if over else "paused" if self.random.random() < 0.05 else "active",
                )

    def serve(self, year: AcademicYear, day: date, service: str) -> None:
        kit, rng = self.kit, self.random
        dishes = [id_ for id_, n in self.items.items() if self.plan.dishes[n].service == service]
        chosen = rng.sample(dishes, min(ON_THE_MENU, len(dishes)))
        menu = f"dmn-{kit.school.short}-{day:%y%m%d}-{service}"
        kit.add(
            "daily_menus",
            id=menu,
            campus_id=kit.school.campus_id,
            date=day,
            service=service,
            published_at=at(day - timedelta(7), 14, 0),
        )
        for position, item in enumerate(chosen):
            kit.add("daily_menu_items", daily_menu_id=menu, position=position, item_id=item)
        if service == "lunch" and (kit.today - day).days < 45:
            self.order_ahead(year, day, menu, chosen)
        if not kit.duty.past(day):
            return
        # On Saturday the school is over at noon.
        usual = self.plan.sales_a_day / 2 * (0.4 if day.isoweekday() == 6 else 1)
        buyers = rng.sample(self.fans[year.index], max(0, round(rng.gauss(usual, usual / 8))))
        buyers += [one for one in kit.focus if one not in buyers and kit.place(one, year) and rng.random() < 0.3]
        for one in buyers:
            if one.joined_on <= day:
                self.sell(one, day, service, chosen)

    def eats(self, one: Learner, items: list[str]) -> list[str]:
        no = set(self.allergic.get(one.id, ()))
        return [item for item in items if not no & set(self.plan.dishes[self.items[item]].allergens)]

    def sell(self, one: Learner, day: date, service: str, menu: list[str]) -> None:
        kit, rng = self.kit, self.random
        fits = self.eats(one, menu)
        if not fits:
            return
        id_ = kit.next_id("pos", "pos_sales")
        lines = [(item, rng.choice((1, 1, 1, 2))) for item in rng.sample(fits, min(len(fits), rng.choice((1, 1, 2))))]
        price = {item: self.plan.dishes[self.items[item]].price * RUPEE for item, _ in lines}
        total = sum(price[item] * count for item, count in lines)
        hour, minute = OPEN[service]
        when = at(day, hour, minute) + timedelta(seconds=rng.randint(0, 1500))
        seller = kit.duty.one((self.plan.canteen,), day, rng).id
        kit.add(
            "pos_sales",
            id=id_,
            campus_id=kit.school.campus_id,
            buyer_kind="learner",
            buyer_ref_id=learner_profile(one),
            total=total,
            currency="INR",
            payment="wallet",
            wallet_entry_id=self.purse.spend(one, when, total, "M54", id_, seller),
            at=when,
            client_id=stamp(id_),
            device_id="till-canteen",
            recorded_by_staff_profile_id=seller,
        )
        for position, (item, count) in enumerate(lines):
            kit.add(
                "pos_sale_lines",
                pos_sale_id=id_,
                position=position,
                item_id=item,
                quantity=count,
                unit_price=price[item],
            )
        if rng.random() < 0.002:
            back, later = kit.next_id("prf", "pos_sale_refunds"), when + timedelta(minutes=4)
            kit.add(
                "pos_sale_refunds",
                id=back,
                pos_sale_id=id_,
                kind="void",
                total=total,
                currency="INR",
                reason=rng.choice(("wrong_item", "quality", "duplicate")),
                wallet_entry_id=self.purse.refund(one, later, total, "M54", back, seller),
                recorded_by_staff_profile_id=seller,
                at=later,
            )
            for position, (item, count) in enumerate(lines):
                kit.add(
                    "pos_sale_refund_lines",
                    refund_id=back,
                    position=position,
                    item_id=item,
                    quantity=count,
                    unit_price=price[item],
                )

    def order_ahead(self, year: AcademicYear, day: date, menu: str, items: list[str]) -> None:
        kit, rng = self.kit, self.random
        people = rng.sample(self.fans[year.index], rng.randint(8, 16))
        people += [one for one in kit.focus if one not in people and kit.place(one, year) and rng.random() < 0.5]
        for one in people:
            fits = self.eats(one, items)
            refused = len(fits) < len(items) and rng.random() < 0.5
            wanted = [item for item in items if item not in fits][:1] if refused else fits[: rng.randint(1, 2)]
            if not wanted:
                continue
            asked = at(min(day, kit.today) - timedelta(rng.randint(1, 3)), rng.randint(17, 21), rng.randint(0, 59))
            state = "refused_allergy" if refused else "cancelled" if rng.random() < 0.05 else "placed"
            if state == "placed" and kit.duty.past(day):
                state = "collected"
            id_ = kit.next_id("pre", "pre_orders")
            kit.add(
                "pre_orders",
                id=id_,
                learner_id=one.id,
                daily_menu_id=menu,
                status=state,
                placed_by_person_id=one.home.guardians[0].id,
                created_at=asked,
                updated_at=at(day, 12, 20) if state == "collected" else asked,
            )
            for position, item in enumerate(wanted):
                kit.add("pre_order_items", pre_order_id=id_, position=position, item_id=item)

    def tables(self) -> Tables:
        return self.kit.tables(
            "menu_items",
            "daily_menus",
            "daily_menu_items",
            "meal_plans",
            "pre_orders",
            "pre_order_items",
            "pos_sales",
            "pos_sale_lines",
            "pos_sale_refunds",
            "pos_sale_refund_lines",
        )
