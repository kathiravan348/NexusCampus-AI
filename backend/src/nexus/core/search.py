"""Typed words and ids in lists (NEX-890): the same rules for every list that can be searched."""

from collections.abc import Mapping
from typing import Annotated, Any

from fastapi import Depends, Query
from pydantic import Field, StringConstraints
from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.bodies import parse_body
from nexus.core.pagination import PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX, PageQuery
from nexus.core.schemas import Contract

IDS_MAX = 100
Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Ids = Annotated[list[Id], Field(min_length=1, max_length=IDS_MAX)]


class SearchPage(Contract):
    """The words and the page of a `POST …/search`. Words are names, so they never stand in an address or a log."""

    search: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    page: Annotated[int, Field(ge=1, strict=True)] = 1
    page_size: Annotated[int, Field(ge=1, le=PAGE_SIZE_MAX, strict=True)] = PAGE_SIZE_DEFAULT

    @property
    def paging(self) -> PageQuery:
        return PageQuery(page=self.page, page_size=self.page_size)


def every_word(search: str, *columns: InstrumentedAttribute[Any]) -> ColumnElement[bool]:
    """Each word occurs in one of the columns; capital letters do not matter, `%` and `_` are plain characters."""
    return and_(*(or_(*(column.icontains(word, autoescape=True) for column in columns)) for word in search.split()))


def given(values: Mapping[str, str | None], lists: tuple[str, ...] = ()) -> dict[str, Any]:
    """Query values that were given; an empty one means no filter. Those in `lists` are split at commas."""
    found = {key: value.strip() for key, value in values.items() if value and value.strip()}
    return {key: value.split(",") if key in lists else value for key, value in found.items()}


class IdsFilter(Contract):
    ids: Ids | None = None


def ids_filter(ids: Annotated[str | None, Query()] = None) -> list[str] | None:
    return parse_body(IdsFilter, given({"ids": ids}, lists=("ids",))).ids


#: `?ids=a,b`: only the rows that a screen names, at most 100. It narrows what the reader may see and never widens it.
WantedIds = Annotated[list[str] | None, Depends(ids_filter)]
