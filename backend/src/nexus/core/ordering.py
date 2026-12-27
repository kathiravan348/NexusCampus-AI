"""Orders of lists that people work through."""

from typing import Any

from sqlalchemy import ColumnElement, case, func
from sqlalchemy.orm import InstrumentedAttribute


def ranked(column: InstrumentedAttribute[Any], *groups: tuple[str, ...]) -> ColumnElement[int]:
    """Rows of the first group of states come first, then those of the second; any other state comes last."""
    return case(*((column.in_(group), place) for place, group in enumerate(groups)), else_=len(groups))


def next_first(moment: InstrumentedAttribute[Any]) -> tuple[ColumnElement[int], ColumnElement[Any]]:
    """What is still to come stands first, the nearest on top; what is over follows, the latest first."""
    over = case((moment >= func.now(), 0), else_=1)
    return over, func.abs(func.extract("epoch", moment - func.now()))
