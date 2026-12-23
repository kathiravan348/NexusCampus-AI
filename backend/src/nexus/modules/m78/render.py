"""The HTML of a public web page (NEX-697, D297). Every value is escaped; a page has no script and loads nothing."""

import base64
import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from functools import lru_cache
from html import escape
from pathlib import Path
from typing import Any

from nexus.modules.m03.contrast import DEFAULT_COLORS, HEX, MODES
from nexus.modules.m03.schemas import EffectiveTheme

#: Texts of the public pages per language, written by `pnpm export:fixtures` from the message catalogue.
TEXTS: dict[str, dict[str, str]] = json.loads(Path(__file__).with_name("site_texts.json").read_text(encoding="utf-8"))
_BOLD = re.compile(r"\*\*([^*]+)\*\*")
RTL = frozenset({"ar", "dv", "fa", "he", "ks", "ps", "sd", "ug", "ur", "yi"})
_COLORS = (
    "bg-ground", "bg-surface", "text-primary", "text-secondary", "border-default", "border-strong",
    "brand-primary", "brand-primary-text", "on-brand", "danger-text",
)  # fmt: skip
_CSS = """
*{box-sizing:border-box}
body{margin:0;background:var(--bg-ground);color:var(--text-primary);font:1.0625rem/1.6 system-ui,sans-serif;
overflow-wrap:anywhere}
a{color:var(--brand-primary-text)}
:focus-visible{outline:3px solid var(--brand-primary);outline-offset:2px}
.skip{position:absolute;inset-block-start:-10rem}
.skip:focus{inset-block-start:0;background:var(--bg-surface);padding:1rem}
header,footer{background:var(--bg-surface);border-block:1px solid var(--border-default)}
header>div,main,footer>div{max-inline-size:48rem;margin-inline:auto;padding:1rem}
header strong{font-size:1.25rem}
nav ul{list-style:none;display:flex;flex-wrap:wrap;gap:0 1rem;margin:0;padding:0}
nav a{display:inline-flex;align-items:center;min-block-size:2.75rem}
nav a[aria-current]{font-weight:700}
h1{font-size:2rem;line-height:1.2}
.field{margin-block:1rem}
.field label,.field .label{display:block;font-weight:600}
input:not([type=checkbox]),select{inline-size:100%;min-block-size:2.75rem;padding:.5rem;font:inherit;
color:inherit;background:var(--bg-surface);border:1px solid var(--border-strong);border-radius:.5rem}
.consent{display:flex;gap:.5rem;align-items:flex-start}
input[type=checkbox]{inline-size:1.5rem;block-size:1.5rem;flex:none;margin:0}
button{min-block-size:2.75rem;padding:.5rem 1.5rem;font:inherit;font-weight:600;border:0;border-radius:.5rem;
background:var(--brand-primary);color:var(--on-brand)}
.error{color:var(--danger-text);font-weight:600}
.trap{position:absolute;inset-inline-start:-100vw;inline-size:1px;block-size:1px;overflow:hidden}
"""


@dataclass(frozen=True)
class Link:
    label: str
    href: str
    #: The language of what it leads to, when it is another one.
    locale: str | None = None
    current: bool = False


@dataclass(frozen=True)
class EnquiryForm:
    programs: Sequence[tuple[str, str]]
    campuses: Sequence[tuple[str, str]]
    values: Mapping[str, str] = field(default_factory=dict)
    #: Field name → text key. An empty name stands for the whole form.
    errors: Mapping[str, str] = field(default_factory=dict)
    sent: bool = False


@dataclass(frozen=True)
class View:
    locale: str
    institution: str
    home: str
    title: str
    blocks: Sequence[Mapping[str, Any]]
    theme: EffectiveTheme
    seo: Mapping[str, Any] | None = None
    canonical: str | None = None
    alternates: Sequence[tuple[str, str]] = ()
    menu: Sequence[Link] = ()
    languages: Sequence[Link] = ()
    news: Sequence[Link] = ()
    form: EnquiryForm | None = None
    #: Turns a path of the site into an address in this language.
    prefix: str = ""


def say(locale: str, key: str, **values: str) -> str:
    texts = TEXTS.get(locale.split("-")[0].lower(), TEXTS["en"])
    text = texts.get(key) or TEXTS["en"][key]
    for name, value in values.items():
        text = text.replace(f"{{{name}}}", value)
    return text


@lru_cache(maxsize=64)
def _style(colors: tuple[tuple[tuple[str, str], ...], ...]) -> str:
    light, dark = (";".join(f"--{name}:{value}" for name, value in mode) for mode in colors)
    return f":root{{color-scheme:light dark;{light}}}\n@media (prefers-color-scheme:dark){{:root{{{dark}}}}}{_CSS}"


def style_of(theme: EffectiveTheme) -> str:
    """The institution's own colours; anything that is no colour is left out."""
    modes = []
    for mode in MODES:
        own = {name: value for name, value in getattr(theme, mode).items() if HEX.fullmatch(value)}
        modes.append(tuple((name, {**DEFAULT_COLORS[mode], **own}[name]) for name in _COLORS))
    return _style(tuple(modes))


def policy_of(style: str) -> str:
    digest = base64.b64encode(hashlib.sha256(style.encode()).digest()).decode()
    return (
        f"default-src 'none'; style-src 'sha256-{digest}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )


def _lang(locale: str) -> str:
    direction = "rtl" if locale.split("-")[0].lower() in RTL else "ltr"
    return f'lang="{escape(locale)}" dir="{direction}"'


def _words(line: str) -> str:
    return _BOLD.sub(r"<strong>\1</strong>", escape(line))


def prose(text: str) -> str:
    """Paragraphs, `- ` lists and `**bold**`; everything else stays as it was written."""
    out: list[str] = []
    for part in text.replace("\r\n", "\n").split("\n\n"):
        items: list[str] = []
        lines: list[str] = []
        for line in [*part.split("\n"), None]:
            if line is not None and line.startswith("- "):
                if lines:
                    out.append(f"<p>{'<br>'.join(lines)}</p>")
                    lines = []
                items.append(f"<li>{_words(line[2:])}</li>")
                continue
            if items:
                out.append(f"<ul>{''.join(items)}</ul>")
                items = []
            if line is None:
                if lines:
                    out.append(f"<p>{'<br>'.join(lines)}</p>")
            elif line.strip():
                lines.append(_words(line))
    return "".join(out)


def _anchor(link: Link) -> str:
    language = f' {_lang(link.locale)} hreflang="{escape(link.locale)}"' if link.locale else ""
    current = ' aria-current="page"' if link.current else ""
    return f'<li><a href="{escape(link.href)}"{language}{current}>{escape(link.label)}</a></li>'


def _nav(label: str, links: Sequence[Link]) -> str:
    return f'<nav aria-label="{escape(label)}"><ul>{"".join(map(_anchor, links))}</ul></nav>' if links else ""


def _contact(block: Mapping[str, Any]) -> str:
    rows = []
    if block["address"]:
        rows.append("<br>".join(map(escape, block["address"].splitlines())))
    if block["phone"]:
        phone = escape(block["phone"])
        rows.append(f'<a href="tel:{phone}" dir="ltr">{phone}</a>')
    if block["email"]:
        email = escape(block["email"])
        rows.append(f'<a href="mailto:{email}">{email}</a>')
    return f"<address>{''.join(f'<p>{row}</p>' for row in rows)}</address>"


def _block(view: View, block: Mapping[str, Any]) -> str:
    kind = block["type"]
    if kind == "heading":
        level = 3 if block["level"] == 3 else 2
        return f"<h{level}>{escape(block['text'])}</h{level}>"
    if kind == "text":
        return prose(block["markdown"])
    if kind == "link":
        inside = block["href"].startswith("/")
        href = view.prefix + block["href"] if inside else block["href"]
        rel = "" if inside else ' rel="noopener noreferrer"'
        return f'<p><a href="{escape(href)}"{rel}>{escape(block["label"])}</a></p>'
    if kind == "contact":
        return _contact(block)
    if kind == "enquiry_form" and view.form is not None:
        return _form(view, view.form)
    return ""  # a picture has no public file yet


def _field(view: View, form: EnquiryForm, name: str, label: str, kind: str = "text", more: str = "") -> str:
    error = form.errors.get(name)
    note = f'<p class="error" id="{name}-error">{escape(say(view.locale, error))}</p>' if error else ""
    told = f' aria-invalid="true" aria-describedby="{name}-error"' if error else ""
    return (
        f'<div class="field"><label for="{name}">{escape(say(view.locale, label))}</label>'
        f'<input id="{name}" name="{name}" type="{kind}" value="{escape(form.values.get(name, ""))}"{told}{more}>'
        f"{note}</div>"
    )


def _choice(view: View, form: EnquiryForm, name: str, label: str, options: Sequence[tuple[str, str]]) -> str:
    if not options:
        return ""
    chosen = form.values.get(name, "")
    rows = "".join(
        f'<option value="{escape(key)}"{" selected" if key == chosen else ""}>{escape(text)}</option>'
        for key, text in [("", say(view.locale, "m12.public.noPreference")), *options]
    )
    title = escape(say(view.locale, label))
    return (
        f'<div class="field"><label for="{name}">{title}</label><select id="{name}" name="{name}">{rows}</select></div>'
    )


def _form(view: View, form: EnquiryForm) -> str:
    def text(key: str) -> str:
        return escape(say(view.locale, key, institution=view.institution))

    if form.sent:
        return (
            f'<div role="status" id="enquiry"><h2>{text("m12.public.thankYouTitle")}</h2>'
            f"<p>{text('m12.public.thankYouBody')}</p></div>"
        )
    whole = form.errors.get("")
    consent = form.errors.get("consent")
    told = ' aria-invalid="true" aria-describedby="consent-error"' if consent else ""
    name = ' required maxlength="200"'
    return "".join(
        (
            f'<form method="post" action="#enquiry" id="enquiry" novalidate><p>{text("m12.public.intro")}</p>',
            f'<p class="error" role="alert">{text(whole)}</p>' if whole else "",
            _field(view, form, "learnerName", "m12.add.learner", more=name),
            _field(view, form, "contactName", "m12.add.contact", more=f'{name} autocomplete="name"'),
            _field(view, form, "contactPhone", "m12.add.phone", "tel", ' autocomplete="tel" dir="ltr"'),
            _field(view, form, "contactEmail", "m12.add.email", "email", ' autocomplete="email" dir="ltr"'),
            _choice(view, form, "programId", "m12.add.program", form.programs),
            _choice(view, form, "campusId", "m12.add.campus", form.campuses),
            f'<div class="trap" aria-hidden="true"><label for="website">{text("m12.public.website")}</label>'
            '<input id="website" name="website" tabindex="-1" autocomplete="off"></div>',
            '<div class="field"><div class="consent"><input id="consent" name="consent" type="checkbox" value="yes" '
            f"required{told}> "
            f'<label for="consent" class="label">{text("m12.public.consent")}</label></div>',
            f'<p class="error" id="consent-error">{text(consent)}</p>' if consent else "",
            f'</div><button type="submit">{text("m12.public.submit")}</button></form>',
        )
    )


def _head(view: View, style: str) -> str:
    seo = view.seo
    title = escape(seo["title"] if seo else view.title)
    rows = [
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{title} · {escape(view.institution)}</title>",
    ]
    if seo is None or seo["noIndex"]:
        rows.append('<meta name="robots" content="noindex">')
    if seo is not None:
        description = escape(seo["description"])
        rows += [
            f'<meta name="description" content="{description}">',
            f'<meta property="og:title" content="{title}"><meta property="og:description" content="{description}">',
            '<meta property="og:type" content="website">',
        ]
    if view.canonical:
        rows.append(f'<link rel="canonical" href="{escape(view.canonical)}">')
    rows += [
        f'<link rel="alternate" hreflang="{escape(code)}" href="{escape(href)}">' for code, href in view.alternates
    ]
    return "".join([*rows, f"<style>{style}</style>"])


def page(view: View) -> tuple[str, str]:
    """The page and its content security policy."""
    style = style_of(view.theme)
    news = ""
    if view.news:
        rows = "".join(map(_anchor, view.news))
        news = f"<section><h2>{escape(say(view.locale, 'm78.public.news'))}</h2><ul>{rows}</ul></section>"
    html = (
        f"<!doctype html><html {_lang(view.locale)}><head>{_head(view, style)}</head><body>"
        f'<a class="skip" href="#content">{escape(say(view.locale, "common.skipToContent"))}</a>'
        f'<header><div><strong><a href="{escape(view.home)}">{escape(view.institution)}</a></strong>'
        f"{_nav(say(view.locale, 'm78.public.menu'), view.menu)}</div></header>"
        f'<main id="content"><h1>{escape(view.title)}</h1>{"".join(_block(view, b) for b in view.blocks)}{news}</main>'
        f"<footer><div>{_nav(say(view.locale, 'm04.localeSwitch.label'), view.languages)}"
        f"<p>{escape(view.institution)}</p></div></footer></body></html>"
    )
    return html, policy_of(style)
