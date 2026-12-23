"""M77 reads (D244, D298). Which key signs an app is for people who build or send it."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Select, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, Resource
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m47.service import read_page
from nexus.modules.m77.models import AppBuild, AppProfile, AppRelease, SigningKey, StoreListing
from nexus.modules.m77.schemas import (
    BuildOut,
    BuildStatus,
    KeyStatus,
    ListingOut,
    Platform,
    ProfileOut,
    ProfileStatus,
    ReleaseOut,
    SigningKeyOut,
    Track,
)
from nexus.modules.online import filter_value, not_found, read_any

READ, MANAGE, SUBMIT = "m77.apps.read", "m77.apps.manage", "m77.releases.submit"
router = APIRouter(prefix="/api/v1", tags=["m77"])
Reader = Annotated[Authorized, Depends(read_any("M77", READ, MANAGE, SUBMIT), scope="function")]
KeyReader = Annotated[Authorized, Depends(read_any("M77", MANAGE, SUBMIT), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
ProfileId = Annotated[str | None, Query(alias="profileId")]


async def _own(auth: Authorized, *permissions: str, whole: bool = False) -> Select[AppProfile]:
    """The apps of the viewer's institutions. `whole`: the right must cover the institution, not one campus of it."""
    db = auth.ctx.db
    rows = (await db.execute(select(Institution.id, Institution.group_id))).all()
    places = {row.id: [Resource(group_id=row.group_id, institution_id=row.id)] for row in rows}
    if not whole:
        groups = {row.id: row.group_id for row in rows}
        for campus in await db.execute(select(Campus.id, Campus.institution_id)):
            at = campus.institution_id
            places[at].append(Resource(group_id=groups[at], institution_id=at, campus_id=campus.id))
    held = [
        institution
        for institution, resources in places.items()
        if any(auth.grants.allows(code, resource) for code in permissions for resource in resources)
    ]
    return select(AppProfile).where(AppProfile.institution_id.in_(held))


async def _ids(auth: Authorized, own: Select[AppProfile], value: str | None) -> Select[str]:
    """The ids of these apps, or of the one named in the query; one the viewer may not see is the same as none."""
    ids = own.with_only_columns(AppProfile.id)
    wanted = filter_value(value, "profileId")
    if wanted is None:
        return ids
    if await auth.ctx.db.scalar(ids.where(AppProfile.id == wanted)) is None:
        raise not_found()
    return ids.where(AppProfile.id == wanted)


@router.get("/mobile-app-profiles")
async def profiles(auth: Reader, page: Paging, status: str | None = None) -> Page[ProfileOut]:
    query = await _own(auth, READ, MANAGE, SUBMIT)
    if (wanted := filter_value(status, "status", get_args(ProfileStatus))) is not None:
        query = query.where(AppProfile.status == wanted)
    return await read_page(auth, query.order_by(AppProfile.created_at, AppProfile.id), ProfileOut, page)


@router.get("/mobile-app-builds")
async def builds(auth: Reader, page: Paging, profile_id: ProfileId = None, status: str | None = None) -> Page[BuildOut]:
    ids = await _ids(auth, await _own(auth, READ, MANAGE, SUBMIT), profile_id)
    query = select(AppBuild).where(AppBuild.profile_id.in_(ids))
    if (wanted := filter_value(status, "status", get_args(BuildStatus))) is not None:
        query = query.where(AppBuild.status == wanted)
    return await read_page(auth, query.order_by(AppBuild.requested_at.desc(), AppBuild.id), BuildOut, page)


@router.get("/mobile-app-listings")
async def listings(
    auth: Reader, page: Paging, profile_id: ProfileId = None, platform: str | None = None
) -> Page[ListingOut]:
    ids = await _ids(auth, await _own(auth, READ, MANAGE, SUBMIT), profile_id)
    query = select(StoreListing).where(StoreListing.profile_id.in_(ids))
    if (wanted := filter_value(platform, "platform", get_args(Platform))) is not None:
        query = query.where(StoreListing.platform == wanted)
    order = (StoreListing.profile_id, StoreListing.platform, StoreListing.locale)
    return await read_page(auth, query.order_by(*order), ListingOut, page)


@router.get("/mobile-app-releases")
async def releases(
    auth: Reader, page: Paging, profile_id: ProfileId = None, track: str | None = None
) -> Page[ReleaseOut]:
    ids = await _ids(auth, await _own(auth, READ, MANAGE, SUBMIT), profile_id)
    query = select(AppRelease).where(AppRelease.build_id.in_(select(AppBuild.id).where(AppBuild.profile_id.in_(ids))))
    if (wanted := filter_value(track, "track", get_args(Track))) is not None:
        query = query.where(AppRelease.track == wanted)
    return await read_page(auth, query.order_by(AppRelease.created_at.desc(), AppRelease.id), ReleaseOut, page)


@router.get("/mobile-app-signing-keys")
async def signing_keys(
    auth: KeyReader, page: Paging, profile_id: ProfileId = None, status: str | None = None
) -> Page[SigningKeyOut]:
    ids = await _ids(auth, await _own(auth, MANAGE, SUBMIT, whole=True), profile_id)
    query = select(SigningKey).where(SigningKey.profile_id.in_(ids))
    if (wanted := filter_value(status, "status", get_args(KeyStatus))) is not None:
        query = query.where(SigningKey.status == wanted)
    return await read_page(auth, query.order_by(SigningKey.created_at.desc(), SigningKey.id), SigningKeyOut, page)
