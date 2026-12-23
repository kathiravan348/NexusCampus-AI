"""The public list of Android apps that belong to this address (D299). Phones read it before they open the app fully."""

from itertools import groupby
from textwrap import wrap
from typing import Any

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text

from nexus.core import db

router = APIRouter(tags=["m77"], include_in_schema=False)


@router.get("/.well-known/assetlinks.json")
async def app_links() -> Response:
    async with db.sessionmaker()() as session, session.begin():
        rows = (await session.execute(text("SELECT bundle_id, fingerprint FROM nexus_app_links()"))).all()
    body: list[dict[str, Any]] = [
        {
            "relation": ["delegate_permission/common.handle_all_urls"],
            "target": {
                "namespace": "android_app",
                "package_name": bundle_id,
                "sha256_cert_fingerprints": [":".join(wrap(row.fingerprint.upper(), 2)) for row in own],
            },
        }
        for bundle_id, own in groupby(rows, key=lambda row: row.bundle_id)
    ]
    return JSONResponse(body, headers={"Cache-Control": "public, max-age=300"})
