"""M31 content studio reads, lesson authoring, accessibility checks and publishing (visibility, rules and errors as
`m31.ts`, NEX-282). The caller owns the transaction; `Idempotency-Key` replays are handled by `core/idempotency.py`."""

from datetime import UTC, datetime
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse
from sqlalchemy import ColumnElement, Select, any_, false, func, or_, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail, error_response
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m29.models import Outcome
from nexus.modules.m31.models import ContentAsset, ContentAttempt, ContentItem
from nexus.modules.m31.schemas import (
    ContentAssetOut,
    ContentAttemptOut,
    ContentItemOut,
    ContentLessonInput,
    compute_accessibility,
    invalid_fields,
    parse_json,
    parse_lesson,
    require_empty_body,
)

READ = "m31.content.read"
MANAGE = "m31.content.manage"
PUBLISH = "m31.content.publish"
_A11Y_MSG = "Accessibility errors must be resolved"


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def _visible_items(auth: Authorized) -> ColumnElement[bool]:
    stored = _no_pending_assets()
    return stored if auth.grants.has(MANAGE) else stored & (ContentItem.status == "published")


def _no_pending_assets() -> ColumnElement[bool]:
    # Hide items with out-of-band pending references, including references inside lesson blocks and packages.
    aid = ContentAsset.id
    blocks = ContentItem.blocks
    referenced = or_(
        ContentItem.asset_id == aid,
        aid == any_(ContentItem.text_track_asset_ids),
        ContentItem.package["assetId"].astext == aid,
        blocks.contains(func.jsonb_build_array(func.jsonb_build_object("type", "image", "assetId", aid))),
        blocks.contains(func.jsonb_build_array(func.jsonb_build_object("type", "video", "assetId", aid))),
        blocks.contains(
            func.jsonb_build_array(
                func.jsonb_build_object("type", "video", "captionAssetIds", func.jsonb_build_array(aid))
            )
        ),
    )
    pending = select(aid).where(ContentAsset.upload_state == "pending", referenced).correlate(ContentItem)
    return ~pending.exists()


async def _page_of[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], schema: type[Out], page: PageQuery
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([schema.model_validate(row, from_attributes=True) for row in rows], total, page)


def _item_out(row: ContentItem) -> ContentItemOut:
    return ContentItemOut.model_validate(row, from_attributes=True)


async def _load_for_update(auth: Authorized, item_id: str, *, read_assets: bool = False) -> ContentItem:
    statement = select(ContentItem).where(ContentItem.id == item_id)
    if read_assets:
        statement = statement.where(_no_pending_assets())
    row = await auth.ctx.db.scalar(statement.with_for_update())
    if row is None:
        raise _not_found()
    return row


async def items(auth: Authorized, page: PageQuery) -> Page[ContentItemOut]:
    stmt = select(ContentItem).where(_visible_items(auth)).order_by(ContentItem.id)
    return await _page_of(auth, stmt, ContentItemOut, page)


async def item(auth: Authorized, item_id: str) -> ContentItemOut:
    row = await auth.ctx.db.scalar(select(ContentItem).where(ContentItem.id == item_id, _visible_items(auth)))
    if row is None:
        raise _not_found()
    return _item_out(row)


def _asset_ids_of(
    asset_id: str | None,
    text_tracks: list[str],
    package: dict[str, Any] | None,
    blocks: list[dict[str, Any]] | None,
) -> list[str]:
    ids = list(text_tracks)
    if asset_id is not None:
        ids.append(asset_id)
    if package is not None and isinstance(package.get("assetId"), str):
        ids.append(package["assetId"])
    for block in blocks or ():
        kind = block.get("type")
        if kind in ("image", "video") and isinstance(block.get("assetId"), str):
            ids.append(block["assetId"])
        if kind == "video" and isinstance(block.get("captionAssetIds"), list):
            ids.extend(cid for cid in block["captionAssetIds"] if isinstance(cid, str))
    return ids


async def visible_assets(auth: Authorized) -> Select[ContentAsset]:
    statement = select(ContentAsset).where(ContentAsset.upload_state == "stored")
    if not auth.grants.has(MANAGE):
        cols = (ContentItem.asset_id, ContentItem.text_track_asset_ids, ContentItem.package, ContentItem.blocks)
        rows = (await auth.ctx.db.execute(select(*cols).where(_visible_items(auth)))).all()
        visible = {aid for row in rows for aid in _asset_ids_of(*row)}
        statement = statement.where(ContentAsset.id.in_(visible) if visible else false())
    return statement


async def assets(auth: Authorized, page: PageQuery) -> Page[ContentAssetOut]:
    statement = await visible_assets(auth)
    return await _page_of(auth, statement.order_by(ContentAsset.id), ContentAssetOut, page)


async def attempts(auth: Authorized, page: PageQuery, content_item_id: str | None) -> Page[ContentAttemptOut]:
    db, visible = auth.ctx.db, _visible_items(auth)
    if (
        content_item_id is not None
        and await db.scalar(select(ContentItem.id).where(ContentItem.id == content_item_id, visible)) is None
    ):
        raise _not_found()
    statement = (
        select(ContentAttempt)
        .join(ContentItem, ContentItem.id == ContentAttempt.content_item_id)
        .where(visible)
        .order_by(ContentAttempt.id)
    )
    if content_item_id is not None:
        statement = statement.where(ContentAttempt.content_item_id == content_item_id)
    if not auth.grants.has(MANAGE):
        learners = list(await db.scalars(select(Learner.id).where(Learner.person_id == auth.ctx.person_id)))
        statement = statement.where(ContentAttempt.learner_id.in_(learners) if learners else false())
    return await _page_of(auth, statement, ContentAttemptOut, page)


async def _validate_references(auth: Authorized, data: ContentLessonInput) -> None:
    db = auth.ctx.db
    paths: list[str] = []
    if data.outcome_ids:
        found = set(await db.scalars(select(Outcome.id).where(Outcome.id.in_(data.outcome_ids))))
        paths.extend(f"outcomeIds.{i}" for i, oid in enumerate(data.outcome_ids) if oid not in found)
    asset_ids = {b.asset_id for b in data.blocks if b.type in ("image", "video")}
    asset_ids.update(cid for b in data.blocks if b.type == "video" for cid in b.caption_asset_ids)
    asset_kinds: dict[str, str] = {}
    if asset_ids:
        stmt = select(ContentAsset.id, ContentAsset.kind).where(
            ContentAsset.id.in_(asset_ids), ContentAsset.upload_state == "stored"
        )
        asset_kinds = {str(aid): str(kind) for aid, kind in (await db.execute(stmt)).all()}
    for index, block in enumerate(data.blocks):
        if block.type in ("image", "video") and asset_kinds.get(block.asset_id) != block.type:
            paths.append(f"blocks.{index}.assetId")
        if block.type == "video":
            paths.extend(
                f"blocks.{index}.captionAssetIds.{j}"
                for j, cid in enumerate(block.caption_asset_ids)
                if asset_kinds.get(cid) != "captions"
            )
    if paths:
        raise invalid_fields(paths)


async def _active_profile(auth: Authorized, now: datetime) -> RoleProfile:
    day = now.date()
    rows = list(
        await auth.ctx.db.scalars(
            select(RoleProfile)
            .where(
                RoleProfile.person_id == auth.ctx.person_id,
                RoleProfile.status == "active",
                RoleProfile.effective_from <= day,
                or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= day),
            )
            .order_by(RoleProfile.id)
        )
    )
    if not rows:
        raise ApiError(403, "forbidden", "You do not have permission for this action.")
    return min(rows, key=lambda r: (0 if r.kind == "staff" else 1, r.id))


async def _audit(auth: Authorized, action: str, item_id: str, *fields: str) -> None:
    event = AuditInput(
        action=f"m31.contentItem.{action}",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="contentItem",
        target_id=item_id,
        changes=changes(*fields),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def create_lesson(auth: Authorized, body: bytes) -> ContentItemOut:
    data = parse_lesson(parse_json(body))
    await _validate_references(auth, data)
    now = datetime.now(UTC)
    profile = await _active_profile(auth, now)
    row = ContentItem(
        id=new_id("cit"),
        tenant_id=auth.ctx.tenant.tenant_id,
        institution_id=profile.institution_id,
        kind="lesson",
        title=data.title,
        language=data.language,
        outcome_ids=list(data.outcome_ids),
        status="draft",
        version=1,
        blocks=[b.model_dump(by_alias=True, mode="json") for b in data.blocks],
        asset_id=None,
        text_track_asset_ids=[],
        package=None,
        duration_seconds=None,
        ai_assisted=False,
        accessibility=None,
        created_by_profile_id=profile.id,
        created_at=now,
        updated_at=now,
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    await _audit(auth, "created", row.id, "title", "language", "outcomeIds", "blocks")
    return _item_out(row)


async def update_lesson(auth: Authorized, item_id: str, body: bytes) -> ContentItemOut:
    raw = parse_json(body)
    row = await _load_for_update(auth, item_id)
    if row.kind != "lesson" or row.status != "draft":
        raise ApiError(409, "conflict", "Only draft lessons can be edited.")
    data = parse_lesson(raw)
    await _validate_references(auth, data)
    row.title, row.language, row.outcome_ids = data.title, data.language, list(data.outcome_ids)
    row.blocks = [b.model_dump(by_alias=True, mode="json") for b in data.blocks]
    row.accessibility, row.updated_at = None, datetime.now(UTC)
    await auth.ctx.db.flush()
    await _audit(auth, "updated", row.id, "title", "language", "outcomeIds", "blocks", "accessibility")
    return _item_out(row)


async def check_accessibility(auth: Authorized, item_id: str, body: bytes) -> ContentItemOut:
    require_empty_body(body)
    row = await _load_for_update(auth, item_id, read_assets=True)
    now = datetime.now(UTC)
    check = compute_accessibility(row.kind, row.text_track_asset_ids, row.blocks, now)
    if row.status == "published" and any(issue["severity"] == "error" for issue in check["issues"]):
        raise ApiError(409, "conflict", _A11Y_MSG + ".", [ApiErrorDetail(path="accessibility", message=_A11Y_MSG)])
    row.accessibility, row.updated_at = check, now
    await auth.ctx.db.flush()
    await _audit(auth, "accessibilityChecked", row.id, "accessibility")
    return _item_out(row)


async def publish_item(auth: Authorized, item_id: str, body: bytes, request: Request) -> ContentItemOut | JSONResponse:
    require_empty_body(body)
    row = await _load_for_update(auth, item_id, read_assets=True)
    if row.status in ("published", "archived"):
        msg = "Item is already published or archived"
        raise ApiError(409, "conflict", msg + ".", [ApiErrorDetail(path="status", message=msg)])
    now = datetime.now(UTC)
    check = compute_accessibility(row.kind, row.text_track_asset_ids, row.blocks, now)
    if any(issue["severity"] == "error" for issue in check["issues"]):
        # Commit the failing check while returning 409 so `IdempotencyRecorder` frees any Idempotency-Key.
        row.accessibility, row.updated_at = check, now
        await auth.ctx.db.flush()
        await _audit(auth, "accessibilityChecked", row.id, "accessibility")
        return error_response(
            request, 409, "conflict", _A11Y_MSG + ".", [ApiErrorDetail(path="accessibility", message=_A11Y_MSG)]
        )
    row.accessibility, row.status, row.updated_at = check, "published", now
    await auth.ctx.db.flush()
    await _audit(auth, "published", row.id, "status", "accessibility")
    return _item_out(row)
