"""Guarded M25-M28 home and KPI endpoints (counts and aggregates only; rules as `m28.ts`)."""

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Path

from nexus.core.bodies import parse_body
from nexus.core.permissions import Authorized, require
from nexus.modules.m28.attention import attention
from nexus.modules.m28.children import children
from nexus.modules.m28.figures import role_figures
from nexus.modules.m28.module_figures import module_figures
from nexus.modules.m28.numbers import my_numbers, save_numbers
from nexus.modules.m28.schemas import (
    AttentionOut,
    ChildrenOut,
    FiguresOut,
    KpiOut,
    ModuleFiguresOut,
    MyNumbersIn,
    MyNumbersOut,
    RoleHomeOut,
)
from nexus.modules.m28.service import DASHBOARDS_READ, dashboard_kpis, role_home

router = APIRouter(prefix="/api/v1", tags=["m28 homes and dashboards"])
Member = Annotated[Authorized, Depends(require(None, "M28"), scope="function")]
Leader = Annotated[Authorized, Depends(require(DASHBOARDS_READ, "M28"), scope="function")]


@router.get("/me/home")
async def me_home(auth: Member) -> RoleHomeOut:
    return await role_home(auth)


@router.get("/me/attention")
async def me_attention(auth: Member) -> AttentionOut:
    return await attention(auth)


@router.get("/me/figures")
async def me_figures(auth: Member) -> FiguresOut:
    return await role_figures(auth)


@router.get("/module-figures/{module_id}")
async def figures_of_module(
    auth: Member, module_id: Annotated[str, Path(pattern=r"^M(0[1-9]|[1-9]\d)$")]
) -> ModuleFiguresOut:
    return await module_figures(auth, module_id)


@router.get("/me/numbers")
async def me_numbers(auth: Member) -> MyNumbersOut:
    return await my_numbers(auth)


@router.put("/me/numbers")
async def put_numbers(auth: Member, body: Annotated[Any, Body()]) -> MyNumbersOut:
    return await save_numbers(auth, parse_body(MyNumbersIn, body))


@router.get("/me/children")
async def me_children(auth: Member) -> ChildrenOut:
    return await children(auth)


@router.get("/dashboards/kpis")
async def kpis(auth: Leader) -> list[KpiOut]:
    return await dashboard_kpis(auth, datetime.now(UTC))
