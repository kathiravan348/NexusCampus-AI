"""The colours of an institution (M03), its words (M04) and its website in two languages (M78), NEX-912."""

from typing import Any

from nexus.demo.attendance import at
from nexus.demo.kit import Kit
from nexus.demo.structure import Tables

ENGLISH, TAMIL = "en-IN", "ta-IN"
WORDS = (("term.learner", "Student"), ("term.learners", "Students"), ("term.guardian", "Parent"))  # fmt: skip
#: Kind, path, language → title, heading, text.
PAGES = (
    (
        "standard",
        "/",
        ENGLISH,
        "Welcome",
        "Learn and grow together",
        "- Library\n- Laboratories\n- Playground\n- Buses",
    ),
    (
        "standard",
        "/",
        TAMIL,
        "வரவேற்கிறோம்",
        "சேர்ந்து கற்போம், சேர்ந்து வளர்வோம்",
        "- நூலகம்\n- ஆய்வகங்கள்\n- விளையாட்டுத் திடல்\n- பேருந்துகள்",
    ),
    ("standard", "/about", ENGLISH, "About us", "Who we are", "We teach in small steps, in Tamil and in English."),
    (
        "news",
        "/news/sports-day",
        ENGLISH,
        "Sports day",
        "A day on the playground",
        "Thank you to all families who came.",
    ),
)


def _theme(colour: str, on_it: str) -> dict[str, str]:
    return {"brand-primary": colour, "brand-primary-text": colour, "on-brand": on_it}


class Website:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.short, self.head = kit, kit.school.short, kit.duty.head
        self.begun = at(kit.years[0].starts_on, 9)
        self.user = "usr" + self.head.adult.id.removeprefix("per")
        self.look()
        self.words()
        self.website()

    def look(self) -> None:
        kit = self.kit
        kit.add(
            "themes",
            id=f"thm-{self.short}",
            scope_kind="institution",
            scope_target_id=kit.school.institution_id,
            light=_theme(kit.school.colours[0], "#FFFFFF"),
            dark=_theme(kit.school.colours[1], "#0B1122"),
            fonts={"sans": None, "mono": None},
            radius={},
            density="comfortable",
            assets={"logoUrl": None, "faviconUrl": None, "loginImageUrl": None},
            locked_tokens=[],
            version=1,
            updated_by=self.user,
            updated_at=self.begun,
        )

    def words(self) -> None:
        """Schools here say student and parent."""
        for nth, (key, message) in enumerate(WORDS, 1):
            self.kit.add(
                "text_overrides",
                id=f"txo-{self.short}-{nth}",
                scope_kind="institution",
                scope_target_id=self.kit.school.institution_id,
                locale=ENGLISH,
                key=key,
                message=message,
                version=1,
                updated_by=self.user,
                updated_at=self.begun,
            )

    def website(self) -> None:
        kit = self.kit
        site = kit.add(
            "websites",
            id=f"wst-{self.short}",
            institution_id=kit.school.institution_id,
            name=kit.school.name,
            default_locale=ENGLISH,
            locales=[ENGLISH, TAMIL],
            theme_id=f"thm-{self.short}",
            status="published",
            published_at=self.begun,
            created_at=self.begun,
        )
        for nth, (kind, path, locale, title, heading, body) in enumerate(PAGES, 1):
            blocks: list[dict[str, Any]] = [
                {"id": f"wbl-{self.short}-{nth}-1", "type": "heading", "text": heading, "level": 2},
                {"id": f"wbl-{self.short}-{nth}-2", "type": "text", "markdown": body},
            ]
            self.page(site, nth, kind, path, locale, title, blocks)
        address = f"1, Example Campus Road, {kit.school.city}"
        blocks = [
            {"id": f"wbl-{self.short}-0-1", "type": "heading", "text": "Join us", "level": 2},
            {
                "id": f"wbl-{self.short}-0-2",
                "type": "enquiry_form",
                "enquiryFormId": kit.rows["enquiry_forms"][0]["id"],
            },
            {
                "id": f"wbl-{self.short}-0-3",
                "type": "contact",
                "email": f"office@{kit.school.domain}",
                "phone": None,
                "address": address,
            },
        ]
        self.page(site, 0, "admissions_landing", "/admissions", ENGLISH, "Admissions", blocks)

    def page(
        self, site: str, nth: int, kind: str, path: str, locale: str, title: str, blocks: list[dict[str, Any]]
    ) -> None:
        seo = {"title": title, "description": f"{title}: {self.kit.school.name}", "canonicalUrl": None, "noIndex": True}
        self.kit.add(
            "website_pages",
            id=f"wpg-{self.short}-{nth}",
            site_id=site,
            locale=locale,
            kind=kind,
            path=path,
            title=title,
            blocks=blocks,
            seo=seo,
            status="published",
            version=1,
            published_at=self.begun,
            published_by_staff_profile_id=self.head.id,
            updated_at=self.begun,
        )

    def tables(self) -> Tables:
        return self.kit.tables("themes", "text_overrides", "websites", "website_pages")
