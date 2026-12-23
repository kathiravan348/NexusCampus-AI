"""M78 (D243, D273, D274, D296): visitors never see half-finished text, and nothing foreign gets onto a page."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.modules.m78.pages import _cut
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, SCHOOL, TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 12, 17, 9, tzinfo=UTC)
AT_TEXT = "2026-12-17T09:00:00Z"
SITE, HOME, NEWS, OLD = "wst-1", "wpg-home", "wpg-news", "wpg-old"
SEO = {"title": "Our school", "description": "About us.", "canonicalUrl": None, "noIndex": False}
HEADING = {"id": "b-1", "type": "heading", "text": "Welcome", "level": 2}
PICTURE = {"id": "b-2", "type": "image", "fileId": "fil-1", "alt": "The building"}
LINK = {"id": "b-3", "type": "link", "label": "Admissions", "href": "/admissions"}
TEACHER, GUARDIAN = "tom.walsh@riverside.example.edu", "grace.bennett@family.test"


def add_site(conn: Connection, site: str, tenant: str, institution: str, status: str = "published") -> None:
    theme = conn.scalar(text("SELECT id FROM themes WHERE tenant_id = :t ORDER BY id LIMIT 1"), {"t": tenant})
    insert(conn, "websites", id=site, tenant_id=tenant, institution_id=institution, name="A website",
           default_locale="en-IN", locales=["en-IN", "hi-IN"], theme_id=theme, status=status,
           published_at=AT if status == "published" else None, created_at=AT)  # fmt: skip


def add_page(
    conn: Connection, page: str, site: str, tenant: str, path: str = "/", status: str = "published", **values: Any
) -> None:
    staff = conn.scalar(
        text("SELECT id FROM role_profiles WHERE tenant_id = :t AND kind = 'staff' ORDER BY id LIMIT 1"), {"t": tenant}
    )
    live = status == "published"
    row: dict[str, Any] = {
        "locale": "en-IN", "kind": "standard", "title": "A page", "version": 1,
        "blocks": [HEADING, PICTURE], "seo": SEO, **values,
    }  # fmt: skip
    row |= {"blocks": json.dumps(row["blocks"]), "seo": json.dumps(row["seo"])}
    insert(conn, "website_pages", id=page, tenant_id=tenant, site_id=site, path=path, status=status, updated_at=AT,
           published_at=AT if live else None, published_by_staff_profile_id=staff if live else None, **row)  # fmt: skip


def add_draft(conn: Connection, draft: str, page: str | None, blocks: list[dict[str, Any]], **values: Any) -> None:
    seo = values.pop("seo", None)
    insert(conn, "website_page_drafts", **{
        "id": draft, "tenant_id": TENANT, "site_id": SITE, "page_id": page, "locale": "en-IN", "target": "page",
        "proposed_title": None, "proposed_blocks": json.dumps(blocks), "proposed_seo": json.dumps(seo) if seo else None,
        "reasons": ["It is easier to read."], "decision": "pending", "created_at": AT, **values,
    })  # fmt: skip


@pytest.fixture
def web(stage7_db: Engine) -> Iterator[Engine]:
    with stage7_db.begin() as conn:
        foreign = conn.scalar(text("SELECT id FROM institutions WHERE tenant_id = :t LIMIT 1"), {"t": OTHER})
        add_site(conn, SITE, TENANT, SCHOOL)
        add_site(conn, "wst-other", OTHER, str(foreign))
        add_page(conn, HOME, SITE, TENANT, version=2)
        add_page(conn, NEWS, SITE, TENANT, "/news/open-day", "draft", kind="news")
        add_page(conn, OLD, SITE, TENANT, "/old", "archived")
        add_page(conn, "wpg-other", "wst-other", OTHER)
        add_draft(conn, "wds-1", None, [HEADING], proposed_title="Our library")
    yield stage7_db
    with stage7_db.begin() as conn:
        conn.execute(text("DELETE FROM enquiry_forms WHERE institution_id = :i"), {"i": SCHOOL})


def _ids(client: TestClient, path: str) -> set[str]:
    return {row["id"] for row in read(client, path)}


def _change(at: str = AT_TEXT, **values: Any) -> dict[str, Any]:
    return {"updatedAt": at, "title": "New title", "blocks": [HEADING, PICTURE], "seo": SEO, **values}


def test_a_reader_sees_published_content_only(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    assert _ids(client, "websites") == {SITE}
    assert _ids(client, "website-pages") == {HOME, NEWS, OLD}
    assert _ids(client, "website-pages?status=draft&locale=en-IN") == {NEWS}
    assert _ids(client, "website-pages?locale=hi-IN") == set() and _ids(client, "website-page-drafts") == {"wds-1"}
    for path in (
        "websites?status=x",
        "website-pages?status=x",
        "website-pages?locale=x!",
        "website-page-drafts?decision=x",
    ):
        assert read(client, path, 400) == "invalid_request"
    for path in ("website-pages?siteId=wst-other", "website-page-drafts?siteId=wst-other"):
        read(client, path, 404)
    person(client, kc, TEACHER)
    assert _ids(client, "websites") == {SITE} and _ids(client, "website-pages") == {HOME}
    assert _ids(client, "website-pages?status=draft") == set()
    read(client, "website-page-drafts", 403)
    with web.begin() as conn:
        conn.execute(text("UPDATE websites SET status = 'offline', published_at = NULL"))
    assert _ids(client, "websites") == set() == _ids(client, "website-pages")
    read(client, f"website-pages?siteId={SITE}", 404)
    person(client, kc, GUARDIAN)
    read(client, "websites", 403)


def test_a_published_page_changes_through_a_draft(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    draft = send(client, "PATCH", f"website-pages/{HOME}", _change(blocks=[PICTURE, LINK]), 200)
    assert (draft["status"], draft["version"], draft["title"]) == ("draft", 3, "New title") and draft["id"] != HOME
    live = next(row for row in read(client, "website-pages") if row["id"] == HOME)
    assert live["title"] == "A page" and live["updatedAt"] == AT_TEXT
    send(client, "PATCH", f"website-pages/{HOME}", _change(), 409)  # it has a draft now
    again = send(client, "PATCH", f"website-pages/{draft['id']}", _change(draft["updatedAt"]), 200)
    assert again["id"] == draft["id"] and again["updatedAt"] > draft["updatedAt"]
    send(client, "PATCH", f"website-pages/{draft['id']}", _change(draft["updatedAt"]), 409)  # saved in between
    with web.connect() as conn:
        assert audited(conn, draft["id"]) == ["title", "blocks", "seo"]

    done = send(client, "POST", f"website-pages/{draft['id']}/publish", None, 200)
    assert done["status"] == "published" and done["publishedByStaffProfileId"]
    states = {row["id"]: row["status"] for row in read(client, "website-pages")}
    assert states[HOME] == "archived" and states[draft["id"]] == "published"
    send(client, "POST", f"website-pages/{draft['id']}/publish", None, 409)
    send(client, "POST", f"website-pages/{draft['id']}/archive", None, 409)  # the start page of an online site
    send(client, "POST", f"websites/{SITE}/status", {"status": "published"}, 409)
    assert send(client, "POST", f"websites/{SITE}/status", {"status": "offline"}, 200)["publishedAt"] is None
    send(client, "POST", f"website-pages/{draft['id']}/archive", None, 200)
    send(client, "POST", f"websites/{SITE}/status", {"status": "published"}, 409)  # no start page any more


def test_a_new_page(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    body = {"siteId": SITE, "locale": "hi-IN", "kind": "standard", "path": "/library", "title": " पुस्तकालय ",
            "blocks": [HEADING, LINK], "seo": SEO}  # fmt: skip
    page = send(client, "POST", "website-pages", body, 201)
    assert (page["title"], page["version"], page["status"]) == ("पुस्तकालय", 1, "draft")
    send(client, "POST", "website-pages", body, 409)
    assert send(client, "DELETE", f"website-pages/{page['id']}", None, 200)["id"] == page["id"]
    send(client, "DELETE", f"website-pages/{page['id']}", None, 404)
    for kept in (HOME, OLD):
        send(client, "DELETE", f"website-pages/{kept}", None, 409)
    assert send(client, "POST", "website-pages", {**body, "locale": "en-IN", "path": "/old"}, 201)["version"] == 2

    form = {"id": "b-9", "type": "enquiry_form", "enquiryFormId": "pef-000000000000"}
    wrong: list[dict[str, Any]] = [
        {"locale": "ta-IN"}, {"path": "/a/b/c/d/e"}, {"path": "/A"}, {"path": "/a/../b"}, {"path": "/a\n"},
        {"blocks": [HEADING, HEADING]}, {"blocks": [form]}, {"blocks": [PICTURE]}, {"title": " "}, {"extra": 1},
        {"blocks": [{**HEADING, "level": 1}]}, {"seo": {**SEO, "canonicalUrl": "http://example.org/"}},
        *({"blocks": [{**LINK, "href": href}]} for href in (
            "javascript:alert(1)", "http://example.org/", "//example.org", "https://a:b@example.org/", "/a?b=1",
            "https://", "https://example.org/ x", "https://example.org/\nx", "data:text/html,x",
            "https:\\\\example.org",
        )),
        {"blocks": [{"id": "b-8", "type": "contact", "email": None, "phone": None, "address": None}]},
    ]  # fmt: skip
    for change in wrong:
        send(client, "POST", "website-pages", {**body, "path": "/new", **change}, 422)
    send(client, "POST", "website-pages", {**body, "siteId": "wst-other"}, 404)


def test_the_form_of_an_admissions_page_is_the_schools_own(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    body = {"siteId": SITE, "locale": "en-IN", "kind": "admissions_landing", "path": "/admissions",
            "title": "Admissions", "blocks": [HEADING], "seo": SEO}  # fmt: skip
    page = send(client, "POST", "website-pages", body, 201)
    with web.connect() as conn:  # the school had none, so it got one
        own = conn.scalar(text("SELECT id FROM enquiry_forms WHERE institution_id = :i"), {"i": SCHOOL})
    form = page["blocks"][1]
    assert (form["type"], form["enquiryFormId"]) == ("enquiry_form", own) and str(own).startswith("pef-")
    with web.connect() as conn:  # and the public form opens with it
        found = conn.execute(text("SELECT * FROM nexus_public_enquiry_form(:f)"), {"f": own}).one()
    assert tuple(found) == (TENANT, SCHOOL)
    path = f"website-pages/{page['id']}"
    for blocks in ([HEADING], [HEADING, {**form, "enquiryFormId": "pef-000000000000"}], [form, form | {"id": "b-7"}]):
        send(client, "PATCH", path, _change(page["updatedAt"], blocks=blocks), 422)
    send(client, "PATCH", path, _change(page["updatedAt"], blocks=[HEADING, PICTURE, form]), 422)
    assert send(client, "PATCH", path, _change(page["updatedAt"], blocks=[form, HEADING]), 200)["blocks"][0] == form
    second = send(client, "POST", "website-pages", {**body, "path": "/apply"}, 201)
    assert second["blocks"][1]["enquiryFormId"] == own


def test_an_ai_draft_passes_a_person_twice(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    accept = {"decision": "accepted"}
    send(client, "POST", "website-page-drafts/wds-1/decision", accept, 422)  # a new page needs its path
    send(client, "POST", "website-page-drafts/wds-1/decision", {"decision": "dismissed", "path": "/x"}, 422)
    send(client, "POST", "website-page-drafts/wds-1/decision", {**accept, "path": "/"}, 409)
    row = send(client, "POST", "website-page-drafts/wds-1/decision", {**accept, "path": "/library"}, 200)
    page = next(item for item in read(client, "website-pages") if item["id"] == row["pageId"])
    assert (page["status"], page["title"], page["seo"]["title"]) == ("draft", "Our library", "Our library")
    send(client, "POST", "website-page-drafts/wds-1/decision", accept, 409)

    other = {"id": "b-5", "type": "text", "markdown": "More."}
    form = {"id": "b-9", "type": "enquiry_form", "enquiryFormId": "pef-000000000000"}
    with web.begin() as conn:
        add_draft(conn, "wds-2", HOME, [{**HEADING, "text": "Hello"}, other], target="block_copy")
        add_draft(conn, "wds-3", HOME, [{**PICTURE, "fileId": "fil-foreign"}], target="block_copy")
        add_draft(conn, "wds-4", HOME, [form], target="block_copy")
        add_draft(conn, "wds-5", "wpg-gone", [], target="seo", seo=SEO)
    changed = send(client, "POST", "website-page-drafts/wds-2/decision", accept, 200)["pageId"]
    page = next(item for item in read(client, "website-pages") if item["id"] == changed)
    assert changed != HOME and page["blocks"] == [{**HEADING, "text": "Hello"}, PICTURE, other]
    for bad in ("wds-3", "wds-4", "wds-5"):
        send(client, "POST", f"website-page-drafts/{bad}/decision", accept, 409)
        assert send(client, "POST", f"website-page-drafts/{bad}/decision", {"decision": "dismissed"}, 200)["decidedAt"]


def test_the_sites_own_name(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    owner(client, kc)
    path, name = f"websites/{SITE}/domain", "www.example.org"
    assert send(client, "PATCH", path, {"customDomain": name}, 200)["customDomain"] == name
    for wrong in ("localhost", "WWW.example.org", "example.org/x", "https://example.org", "a b.org", "", "x.org\n"):
        send(client, "PATCH", path, {"customDomain": wrong}, 422)
    with web.begin() as conn:
        conn.execute(text("UPDATE websites SET domain_verified_at = now() WHERE id = :s"), {"s": SITE})
    send(client, "PATCH", path, {"customDomain": name}, 200)  # the same name keeps its proof
    with web.begin() as conn:
        assert conn.scalar(text("SELECT domain_verified_at FROM websites WHERE id = :s"), {"s": SITE}) is not None
    send(client, "PATCH", path, {"customDomain": None}, 200)
    with web.begin() as conn:
        assert conn.scalar(text("SELECT domain_verified_at FROM websites WHERE id = :s"), {"s": SITE}) is None
        conn.execute(text("UPDATE websites SET custom_domain = :d WHERE id = 'wst-other'"), {"d": name})
    send(client, "PATCH", path, {"customDomain": name}, 200)  # a claim without proof keeps nobody out
    with web.begin() as conn:
        conn.execute(text("UPDATE websites SET custom_domain = NULL WHERE id = :s"), {"s": SITE})
        conn.execute(text("UPDATE websites SET domain_verified_at = now() WHERE id = 'wst-other'"))
    send(client, "PATCH", path, {"customDomain": name}, 409)


def test_rights_and_places(client: TestClient, kc: FakeKeycloak, web: Engine) -> None:
    writes: list[tuple[str, str, dict[str, Any] | None]] = [
        ("POST", f"websites/{SITE}/status", {"status": "offline"}),
        ("PATCH", f"websites/{SITE}/domain", {"customDomain": None}),
        ("PATCH", f"website-pages/{NEWS}", _change()),
        ("DELETE", f"website-pages/{NEWS}", None),
        ("POST", f"website-pages/{NEWS}/publish", None),
        ("POST", f"website-pages/{HOME}/archive", None),
        ("POST", "website-page-drafts/wds-1/decision", {"decision": "dismissed"}),
    ]
    owner(client, kc)
    for method, path, body in writes:
        foreign = path.replace(SITE, "wst-other").replace(NEWS, "wpg-other").replace(HOME, "wpg-other")
        if foreign != path:
            send(client, method, foreign, body, 404)
    person(client, kc, TEACHER)
    for method, path, body in writes:
        send(client, method, path, body, 403)
    # The rights for one campus do not open the website of the whole school.
    with web.begin() as conn:
        role = conn.scalar(
            text(
                "SELECT ra.role_id FROM role_assignments ra JOIN users u ON u.id = ra.user_id "
                "WHERE u.email = :e AND ra.tenant_id = :t LIMIT 1"
            ),
            {"e": TEACHER, "t": TENANT},
        )
        for code in ("m78.website.manage", "m78.pages.publish"):
            insert(conn, "role_permissions", tenant_id=TENANT, role_id=role, permission_code=code)
    try:
        for method, path, body in writes:
            send(client, method, path, body, 403)
        assert _ids(client, "website-pages") == {HOME} and _ids(client, "website-page-drafts") == set()
    finally:
        with web.begin() as conn:
            conn.execute(
                text("DELETE FROM role_permissions WHERE role_id = :r AND permission_code IN "
                     "('m78.website.manage', 'm78.pages.publish')"), {"r": role}
            )  # fmt: skip


def test_the_database_keeps_the_rules(web: Engine, test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    refused = [
        "DELETE FROM website_pages WHERE id = 'wpg-home' RETURNING 1",
        "DELETE FROM website_pages WHERE id = 'wpg-other' RETURNING 1",
    ]
    failing = [
        "UPDATE websites SET custom_domain = 'a.example.org', domain_verified_at = now()",
        "UPDATE website_pages SET path = '/x'",
        "UPDATE website_pages SET kind = 'news'",
        "UPDATE website_pages SET status = 'draft', published_at = NULL, published_by_staff_profile_id = NULL",
        """UPDATE website_pages SET blocks = '[{"type": "enquiry_form"}]'""",
        "UPDATE website_pages SET title = 'x' WHERE id = 'wpg-home'",
        "UPDATE website_pages SET status = 'draft' WHERE id = 'wpg-old'",
        "UPDATE website_page_drafts SET proposed_title = 'x'",
        "INSERT INTO websites (id) VALUES ('x')",
    ]
    try:
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
            assert [conn.execute(text(sql)).all() for sql in refused] == [[], []]
        for sql in failing:
            with pytest.raises(DBAPIError), app.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
                conn.execute(text(sql))
    finally:
        app.dispose()


def test_a_long_title_is_cut_between_characters() -> None:
    assert _cut("a" * 69 + "😀", 70) == "a" * 69 and _cut("a" * 68 + "😀", 70) == "a" * 68 + "😀"
