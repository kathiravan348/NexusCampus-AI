"""Orders of lists that people work through."""

from typing import Any

from sqlalchemy import ColumnElement, case
from sqlalchemy.orm import InstrumentedAttribute


def ranked(column: InstrumentedAttribute[Any], *groups: tuple[str, ...]) -> ColumnElement[int]:
    """Rows of the first group of states come first, then those of the second; any other state comes last."""
    return case(*((column.in_(group), place) for place, group in enumerate(groups)), else_=len(groups))
