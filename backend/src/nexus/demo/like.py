"""One institution told after another (NEX-899): the same plan with other places, other names and another size."""

import re
from collections.abc import Mapping
from dataclasses import fields, is_dataclass, replace
from typing import Any

from nexus.demo.campus_plan import CampusPlan
from nexus.demo.house_plan import HousePlan

#: So many of one thing are for all learners.
MANY = 1_000
#: The product takes no more on one line.
MOST = 100_000


def told[T](value: T, words: Mapping[str, str], codes: Mapping[str, str] | None = None) -> T:
    """The same data with other words. `words` stand anywhere in a text; `codes` are whole values, e.g. of a job."""

    def turn(one: Any) -> Any:
        if isinstance(one, str):
            if codes and one in codes:
                return codes[one]
            for old, new in words.items():
                one = one.replace(old, new)
            return one
        if is_dataclass(one) and not isinstance(one, type):
            return replace(one, **{part.name: turn(getattr(one, part.name)) for part in fields(one)})
        if isinstance(one, tuple):
            made = tuple(turn(part) for part in one)
            # Two jobs may have become one.
            return tuple(dict.fromkeys(made)) if codes and any(x in codes for x in one if isinstance(x, str)) else made
        if isinstance(one, frozenset):
            return frozenset(turn(part) for part in one)
        if isinstance(one, dict):
            return {turn(key): turn(part) for key, part in one.items()}
        return one

    turned: T = turn(value)
    return turned


#: What the product reads, not people: ids, codes and states.
_MACHINE = re.compile(r"[a-z0-9_.:/$+@#-]*|[A-Z0-9_./:-]*")


def retold(rows: list[dict[str, Any]], words: Mapping[str, str]) -> list[dict[str, Any]]:
    """Rows with other words, whole ones only; the longest first. Ids and codes stay."""
    if not words:
        return rows
    order = sorted(words, key=len, reverse=True)
    find = re.compile(r"(?<!\w)(" + "|".join(map(re.escape, order)) + r")(?!\w)")

    def turn(one: Any) -> Any:
        if isinstance(one, str):
            return one if _MACHINE.fullmatch(one) else find.sub(lambda found: words[found[0]], one)
        if isinstance(one, list):
            return [turn(part) for part in one]
        if isinstance(one, dict):
            return {key: part if key == "id" or key.endswith("Id") else turn(part) for key, part in one.items()}
        return one

    texts = {name for row in rows for name, one in row.items() if isinstance(one, (str, list, dict))}
    texts = {name for name in texts if name != "id" and not name.endswith(("_id", "_ids"))}
    return [{**row, **{name: turn(row[name]) for name in texts if name in row}} for row in rows]


def _round(value: float) -> int:
    """To two digits, as people plan."""
    step: int = 10 ** max(0, len(str(round(value))) - 2)
    return max(1, round(value / step) * step)


def _pieces(count: int, times: float) -> int:
    return min(MOST, _round(count * times)) if count >= MANY else count


def sized_house(house: HousePlan, times: float, *, money: float | None = None) -> HousePlan:
    """What is used, bought and paid for `times` as many learners; `money` where a learner costs more or less."""
    cost = money or times
    return replace(
        house,
        items=tuple(replace(one, monthly=_round(one.monthly * times)) for one in house.items),
        bills=tuple(replace(one, low=_round(one.low * cost), high=_round(one.high * cost)) for one in house.bills),
        extras=tuple(
            replace(one, lines=tuple((text, _pieces(n, times), rupees) for text, n, rupees in one.lines))
            for one in house.extras
        ),
        bank=_round(house.bank * cost),
        loan=_round(house.loan * cost),
        loan_part=_round(house.loan_part * cost),
        budget={account: _round(rupees * cost) for account, rupees in house.budget.items()},
    )


def sized_campus(campus: CampusPlan, times: float) -> CampusPlan:
    return replace(
        campus,
        loans_a_day=_round(campus.loans_a_day * times),
        sales_a_day=_round(campus.sales_a_day * times),
        lunch_plans=_round(campus.lunch_plans * times),
    )
