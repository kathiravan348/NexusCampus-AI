"""M78 pages for visitors (D297): published content only, nothing runs in them, and an enquiry reaches admissions."""

import asyncio
import re
from collections.abc import Iterator
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.devtools import website
from nexus.modules.m12.ratelimit import Limited, Window
from nexus.modules.m78.render import policy_of, prose, style_of
from tests.db.conftest import DbUrls
from tests.db.stage7 import SCHOOL, TENANT
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m78 import HEADING, LINK, NEWS, OLD, SEO, SITE, add_page
from tests.db.stage7.test_m78 import web as web

EVIL = "<script>alert(1)</script>"
FORM = {"id": "b-9", "type": "enquiry_form", "formId": "enf-any"}
PERSON = {"learnerName": "Asha Rao", "contactName": "Ravi Rao", "contactPhone": "+91 98400-12345", "consent": "yes"}
OWN = {"host": "www.example.org"}


class Counting:
    def __init__(self) -> None:
        self.left = 5

    async def hit(self, windows: tuple[Window, ...], ip: str, form_id: str) -> None:
        self.left -= 1
        if self.left < 0:
            raise Limited(60)


@pytest.fixture
def site(client: TestClient, web: Engine) -> Iterator[Engine]:
    state = cast(FastAPI, client.app).state
    state.public_limiter = Counting()
    contact = {"id": "b-4", "type": "contact", "phone": "+914422334455", "email": None, "address": f"1 Road\n{EVIL}"}
    words = {"id": "b-5", "type": "text", "markdown": f"One\n\n- two\n- {EVIL}"}
    with web.begin() as conn:
        add_page(conn, "wpg-adm", SITE, TENANT, "/admissions", kind="admissions_landing", title=f"Join {EVIL}",
                 blocks=[HEADING, words, contact, LINK, FORM])  # fmt: skip
        add_page(conn, "wpg-hi", SITE, TENANT, "/", locale="hi-IN", title="नमस्ते", seo={**SEO, "noIndex": True})
        add_page(conn, "wpg-fair", SITE, TENANT, "/news/fair", kind="news", title="Science fair")
    yield web
    del state.public_limiter
    with web.begin() as conn:
        conn.execute(text("DELETE FROM enquiries WHERE contact_name = 'Ravi Rao'"))


def _enquiries(engine: Engine) -> list[Any]:
    with engine.connect() as conn:
        stmt = "SELECT learner_name, contact_phone, institution_id FROM enquiries WHERE contact_name = 'Ravi Rao'"
        return [tuple(row) for row in conn.execute(text(stmt))]


def test_a_visitor_reads_published_pages(client: TestClient, site: Engine) -> None:
    home = client.get(f"/site/{SITE}/")
    assert home.status_code == 200 and "set-cookie" not in home.headers
    assert '<html lang="en-IN" dir="ltr">' in home.text and "Science fair" in home.text
    assert 'hreflang="hi-IN" href="http' in home.text and f'href="/site/{SITE}/hi-IN/"' in home.text
    policy = home.headers["content-security-policy"]
    assert "script-src" not in policy and "default-src 'none'" in policy and "frame-ancestors 'none'" in policy
    style = re.search(r"<style>(.*?)</style>", home.text, re.S)
    assert style is not None and policy == policy_of(style.group(1))  # the browser accepts exactly this style

    page = client.get(f"/site/{SITE}/admissions").text
    assert "<script" not in page and page.count("&lt;script&gt;") >= 4
    assert "<ul><li>two</li>" in page and f'<a href="/site/{SITE}/admissions">Admissions</a>' in page
    hindi = client.get(f"/site/{SITE}/hi-IN/")
    assert 'lang="hi-IN"' in hindi.text and "सामग्री पर जाएँ" in hindi.text and 'content="noindex"' in hindi.text

    sitemap = client.get(f"/site/{SITE}/sitemap.xml").text
    assert sitemap.count("<url>") == 3 and "/admissions</loc>" in sitemap and "hi-IN" not in sitemap


def test_what_may_not_be_shown_does_not_exist(client: TestClient, site: Engine) -> None:
    def gone(path: str, **headers: str) -> str:
        answer = client.get(path, headers=headers)
        assert answer.status_code == 404
        return answer.text

    unknown = gone("/site/wst-none/")
    for path in ("/site/wst-other/none", f"/site/{SITE}/news/open-day", f"/site/{SITE}/old", f"/site/{SITE}/%00"):
        assert gone(path) == unknown
    assert gone("/site/%00/") == unknown and gone("/own-site/", **OWN) == unknown
    assert "पृष्ठ नहीं मिला" in gone("/site/wst-none/", **{"accept-language": "hi-IN,en;q=0.5"})
    assert NEWS and OLD
    offline = "UPDATE websites SET status = 'offline', published_at = NULL WHERE id = :site"
    online = "UPDATE websites SET status = 'published', published_at = now() WHERE id = :site"
    state = "UPDATE institutions SET status = '{}' WHERE id = :school"
    for wrong, right in ((offline, online), (state.format("suspended"), state.format("active"))):
        ids = {"site": SITE} if ":site" in wrong else {"school": SCHOOL}
        with site.begin() as conn:
            conn.execute(text(wrong), ids)
        try:
            assert gone(f"/site/{SITE}/") == unknown
        finally:
            with site.begin() as conn:
                conn.execute(text(right), ids)
    assert client.get(f"/site/{SITE}/").status_code == 200


def test_an_enquiry_from_the_page(client: TestClient, site: Engine) -> None:
    there = f"/site/{SITE}/admissions"

    def post(path: str = there, **values: str) -> Any:
        return client.post(path, data={**PERSON, **values}, follow_redirects=False)

    wrong = post(contactPhone="", learnerName=f'"{EVIL}')
    assert wrong.status_code == 422 and "Ravi Rao" in wrong.text and "<script" not in wrong.text
    assert 'id="contactPhone-error"' in wrong.text and wrong.headers["cache-control"] == "no-store"
    assert post(consent="no").status_code == 422 and post(campusId="cmp-foreign").status_code == 422
    assert post(website="spam").status_code == 303 and _enquiries(site) == []
    done = post()
    assert done.status_code == 303 and done.headers["location"] == f"{there}?sent=1#enquiry"
    assert _enquiries(site) == [("Asha Rao", "+919840012345", SCHOOL)]
    assert 'role="status"' in client.get(f"{there}?sent=1").text
    refused = post()
    assert refused.status_code == 429 and refused.headers["retry-after"] == "60" and "Ravi Rao" in refused.text
    assert post(f"/site/{SITE}/").status_code == 404  # a page without a form
    assert len(_enquiries(site)) == 1


def test_a_schools_own_name_needs_its_dns_record(client: TestClient, site: Engine) -> None:
    with site.begin() as conn:
        conn.execute(text("UPDATE websites SET custom_domain = :d WHERE id = :s"), {"d": OWN["host"], "s": SITE})
    asked: list[tuple[str, str]] = []

    def answer(kind: website.Answer) -> Any:
        def ask(domain: str, site_id: str) -> website.Answer:
            asked.append((domain, site_id))
            return kind

        return ask

    def status() -> int:
        return client.get("/own-site/admissions", headers=OWN).status_code

    assert website.check_names(site, answer("missing")) == [(SITE, OWN["host"], "missing")] and status() == 404
    website.check_names(site, answer("proved"))
    page = client.get("/own-site/admissions", headers={"host": "WWW.example.org:443"})
    assert page.status_code == 200 and 'rel="canonical" href="https://www.example.org/admissions"' in page.text
    assert '<a href="/admissions">Admissions</a>' in page.text
    assert client.get("/own-site/", headers={"host": "evil.example.org"}).status_code == 404
    assert "Sitemap: https://www.example.org/sitemap.xml" in client.get("/own-site/robots.txt", headers=OWN).text
    website.check_names(site, answer("unknown"))
    assert status() == 200  # a DNS fault takes nothing away
    website.check_names(site, answer("missing"))
    assert status() == 404 and set(asked) == {(OWN["host"], SITE)}


def test_an_operator_makes_a_website(site: Engine, test_db: DbUrls) -> None:
    with site.connect() as conn:
        other = conn.scalar(
            text("SELECT id FROM institutions WHERE tenant_id = :t AND id <> :s ORDER BY id"),
            {"t": TENANT, "s": SCHOOL},
        )

    def add(institution: str | None, *locales: str) -> str:
        made = website.add(test_db.owner_url, TENANT, str(institution), "New site", list(locales))
        return asyncio.run(made, loop_factory=website.LOOP)

    with pytest.raises(ValueError, match="already"):
        add(SCHOOL, "en-IN")
    with pytest.raises(ValueError, match="no such"):
        add("ins-none", "en-IN")
    for locales in ((), ("en", "en"), ("x!",)):
        with pytest.raises(ValueError, match="languages"):
            add(SCHOOL, *locales)
    if other is not None:
        made = add(other, "ta-IN", "en-IN")
        with site.connect() as conn:
            row = conn.execute(text("SELECT status, default_locale FROM websites WHERE id = :i"), {"i": made}).one()
            assert tuple(row) == ("draft", "ta-IN")
            stmt = "SELECT count(*) FROM audit_events WHERE target_id = :i AND action = 'm78.website.created'"
            assert conn.scalar(text(stmt), {"i": made}) == 1


def test_text_and_colours_cannot_break_out() -> None:
    assert prose("a\nb\n- c\nd\r\n\r\n**<b>**") == (
        "<p>a<br>b</p><ul><li>c</li></ul><p>d</p><p><strong>&lt;b&gt;</strong></p>"
    )
    from nexus.modules.m03.service import merge_themes

    theme = merge_themes([])[0]
    theme.light["brand-primary"] = "red}</style><script>"
    theme.dark["brand-primary"] = "#123456"
    style = style_of(theme)
    assert "script" not in style and "--brand-primary:#123456" in style
