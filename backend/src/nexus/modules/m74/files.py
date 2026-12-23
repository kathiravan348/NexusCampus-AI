"""Writes a report result as a CSV, XLSX or PDF file (D264, D288). Nothing here reads data or decides about rights.

A text that a spreadsheet could take for a formula stays text: in CSV it gets a leading apostrophe, in XLSX every text
cell is typed as text. Money is written in full with the decimals of its currency.
"""

import csv
import json
import re
from collections.abc import Iterator
from datetime import date
from decimal import Decimal
from functools import cache
from io import BytesIO, TextIOWrapper
from itertools import chain
from pathlib import Path
from typing import BinaryIO, Literal
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from fontTools.ttLib import TTFont
from fpdf import FPDF
from fpdf.enums import TableBordersLayout
from fpdf.fonts import FontFace

from nexus.modules.m74.engine import Cell, Result

FileFormat = Literal["csv", "xlsx", "pdf"]
CONTENT_TYPES: dict[str, str] = {
    "csv": "text/csv; charset=utf-8",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
}
#: More rows than this make no file; the person adds a filter.
MAX_ROWS: dict[str, int] = {"csv": 50_000, "xlsx": 50_000, "pdf": 2_000}
_HERE = Path(__file__).parent
_LABELS: dict[str, dict[str, str]] = json.loads((_HERE / "labels.json").read_text(encoding="utf-8"))
#: Decimals of the currencies that do not have two (ISO 4217).
_DECIMALS = {
    **dict.fromkeys(("BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND"), 0),
    **dict.fromkeys(("VUV", "XAF", "XOF", "XPF"), 0),
    **dict.fromkeys(("BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"), 3),
}
_FORMULA = re.compile(r"[=+\-@\t\r\n]")
_NUMBER = re.compile(r"[+-]?\d+(\.\d+)?")
_NOT_XML = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]")
_EXCEL_DAY_ZERO = date(1899, 12, 30)
Value = str | int | float | Decimal | date | None


def language_of(*wanted: str | None) -> str:
    """The first wanted language that has texts, or English."""
    return next((base for item in wanted if item and (base := item.split("-")[0].lower()) in _LABELS), "en")


def headings(result: Result, language: str) -> list[str]:
    texts = _LABELS[language]
    names = []
    for column in result.columns:
        name = texts.get(f"field.{column.field}", column.field)
        names.append(name if column.fn is None else texts[f"fn.{column.fn}"].replace("{field}", name))
    return names


def _values(result: Result) -> Iterator[list[Value]]:
    kinds = [column.type for column in result.columns]
    currency_at = next((at for at, column in enumerate(result.columns) if column.field == "currency"), None)

    def value(cell: Cell, kind: str, currency: Cell) -> Value:
        if cell is None:
            return None
        if kind == "minor_units" and isinstance(cell, int):
            decimals = _DECIMALS.get(str(currency), 2)
            return Decimal(cell).scaleb(-decimals).quantize(Decimal(1).scaleb(-decimals))
        return date.fromisoformat(cell) if kind == "date" and isinstance(cell, str) else cell

    for row in result.rows:
        currency = None if currency_at is None else row[currency_at]
        yield [value(cell, kind, currency) for cell, kind in zip(row, kinds, strict=True)]


def _plain(value: Value) -> str:
    return "" if value is None else str(value)


def csv_text(value: Value) -> str:
    text = _plain(value)
    unsafe = isinstance(value, str) and _FORMULA.match(text) and not _NUMBER.fullmatch(text)
    return f"'{text}" if unsafe else text


def _csv(result: Result, names: list[str], out: BinaryIO) -> None:
    # The mark at the start tells a spreadsheet that the text is UTF-8.
    text = TextIOWrapper(out, encoding="utf-8-sig", newline="", write_through=True)
    writer = csv.writer(text)
    writer.writerows([csv_text(value) for value in row] for row in chain([list[Value](names)], _values(result)))
    text.detach()


_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
_DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml"
_XLSX_PARTS = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    f'<Override PartName="/xl/workbook.xml" ContentType="{_TYPE}.sheet.main+xml"/>'
    f'<Override PartName="/xl/styles.xml" ContentType="{_TYPE}.styles+xml"/>'
    f'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="{_TYPE}.worksheet+xml"/></Types>',
    "_rels/.rels": f'<Relationships xmlns="{_RELS}">'
    f'<Relationship Id="rId1" Type="{_DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{_RELS}">'
    f'<Relationship Id="rId1" Type="{_DOC}/worksheet" Target="worksheets/sheet1.xml"/>'
    f'<Relationship Id="rId2" Type="{_DOC}/styles" Target="styles.xml"/></Relationships>',
    "xl/workbook.xml": f'<workbook xmlns="{_MAIN}" xmlns:r="{_DOC}">'
    '<sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>',
    # Styles: 0 plain, 1 heading, 2 date.
    "xl/styles.xml": f'<styleSheet xmlns="{_MAIN}">'
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>'
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
    '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    '</fills><borders count="1"><border/></borders>'
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>',
}
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'


def _xlsx_cell(value: Value, style: int = 0) -> str:
    if value is None:
        return "<c/>"
    if isinstance(value, date):
        return f'<c s="2"><v>{(value - _EXCEL_DAY_ZERO).days}</v></c>'
    if isinstance(value, str):
        text = escape(_NOT_XML.sub("", value))
        return f'<c s="{style}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>'
    return f"<c><v>{value}</v></c>"


def _xlsx(result: Result, names: list[str], out: BinaryIO) -> None:
    with ZipFile(out, "w", ZIP_DEFLATED) as book:
        for name, part in _XLSX_PARTS.items():
            book.writestr(name, _XML + part)
        with book.open("xl/worksheets/sheet1.xml", "w") as sheet:
            sheet.write(f'{_XML}<worksheet xmlns="{_MAIN}"><sheetData>'.encode())
            sheet.write(f"<row>{''.join(_xlsx_cell(name, 1) for name in names)}</row>".encode())
            for row in _values(result):
                sheet.write(f"<row>{''.join(_xlsx_cell(value) for value in row)}</row>".encode())
            sheet.write(b"</sheetData></worksheet>")


_FONTS = {
    "latin": "inter-latin",
    "latinext": "inter-latin-ext",
    "devanagari": "noto-sans-devanagari-devanagari",
    "tamil": "noto-sans-tamil-tamil",
}


@cache
def _letters() -> frozenset[int]:
    known: set[int] = {0x200C, 0x200D}  # joiners shape letters and have no picture of their own
    for file in _FONTS.values():
        with TTFont(_HERE / "fonts" / f"{file}.ttf", lazy=True) as font:
            known.update(font.getBestCmap())
    return frozenset(known)


def pdf_text(text: str) -> str:
    """A letter that no font of the file has is shown as "?", never left out without a sign."""
    known = _letters()
    return "".join(letter if ord(letter) in known else " " if letter.isspace() else "?" for letter in text)


class _Page(FPDF):
    def footer(self) -> None:
        self.set_y(-12)
        self.set_font("latin", size=8)
        self.cell(0, 6, f"{self.page_no()} / {{nb}}", align="C")


def _pdf(result: Result, names: list[str], out: BinaryIO, title: str, day: date) -> None:
    pdf = _Page(orientation="landscape" if len(names) > 5 else "portrait", format="A4")
    for name, file in _FONTS.items():
        pdf.add_font(name, fname=_HERE / "fonts" / f"{file}.ttf")
    pdf.set_fallback_fonts([name for name in _FONTS if name != "latin"], exact_match=False)
    pdf.set_text_shaping(True)  # Hindi and Tamil letters join and change places
    pdf.set_title(title)
    pdf.set_auto_page_break(True, margin=16)
    pdf.add_page()
    pdf.set_font("latin", size=14)
    pdf.multi_cell(0, 8, pdf_text(title), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("latin", size=8)
    pdf.cell(0, 6, day.isoformat(), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    numeric = [column.type in ("integer", "minor_units") for column in result.columns]
    align = tuple("RIGHT" if number else "LEFT" for number in numeric)
    with pdf.table(
        text_align=align,
        borders_layout=TableBordersLayout.HORIZONTAL_LINES,
        line_height=5,
        headings_style=FontFace(fill_color=(232, 232, 232)),
    ) as table:
        table.row(names)
        for row in _values(result):
            table.row([pdf_text(_plain(value)) for value in row])
    pdf.output(out)


def write(kind: FileFormat, result: Result, *, title: str, language: str, day: date) -> BytesIO:
    out = BytesIO()
    names = headings(result, language)
    if kind == "csv":
        _csv(result, names, out)
    elif kind == "xlsx":
        _xlsx(result, names, out)
    else:
        _pdf(result, names, out, title, day)
    out.seek(0)
    return out
