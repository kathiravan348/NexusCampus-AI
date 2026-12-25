"""Bounded, value-only CSV and single worksheet Excel imports."""

import base64
import csv
import io
import re
import zipfile
import zlib
from xml.etree import ElementTree as xml

from nexus.core.errors import ApiError

MAX_FILE = 1_500_000
MAX_ROWS = 1000
MAX_COLS = 64
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def check(ok: bool) -> None:
    if not ok:
        raise ValueError


def sheet(blob: bytes) -> list[list[str]]:
    with zipfile.ZipFile(io.BytesIO(blob)) as book:
        entries = book.infolist()
        check(len(entries) <= 256 and sum(e.file_size for e in entries) <= 8_000_000)
        names = book.namelist()
        check(len(names) == len(set(names)))
        tabs = [n for n in names if re.fullmatch(r"xl/worksheets/[^/]+\.xml", n)]
        check(len(tabs) == 1 and not any("vbaproject" in n.lower() for n in names))

        def tree(path: str) -> xml.Element:
            entry = book.getinfo(path)
            check(entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
            raw = book.read(path).decode("utf-8-sig")
            check("<!" not in raw and "\x00" not in raw and raw.count("<") < 180_000)
            return xml.fromstring(raw)  # noqa: S314

        def content(node: xml.Element) -> str:
            return "".join(t.text or "" for t in node.iter(NS + "t"))

        strings = []
        if "xl/sharedStrings.xml" in names:
            strings = [content(s) for s in tree("xl/sharedStrings.xml").findall(NS + "si")]
        data = tree(tabs[0]).find(NS + "sheetData")
        if data is None:
            raise ValueError
        result: list[list[str]] = []
        for index, row in enumerate(data.findall(NS + "row"), 1):
            check(index <= MAX_ROWS + 1 and int(row.get("r", str(index))) == index)
            values: list[str] = []
            for cell in row.findall(NS + "c"):
                match = re.fullmatch(r"([A-Z]{1,2})([0-9]+)", cell.get("r", ""))
                if not match or int(match[2]) != index or cell.find(NS + "f") is not None:
                    raise ValueError
                col = 0
                for ch in match[1]:
                    col = col * 26 + ord(ch) - 64
                check(len(values) < col <= MAX_COLS)
                values.extend([""] * (col - len(values) - 1))
                kind = cell.get("t", "n")
                check(kind in ("s", "inlineStr", "n", "str", "d"))
                value = cell.findtext(NS + "v", "")
                if kind == "s":
                    check(value.isdecimal())
                    value = strings[int(value)]
                elif kind == "inlineStr":
                    value = content(cell)
                values.append(value)
            result.append(values)
        return result


def parse(encoded: str, fmt: str) -> tuple[list[str], list[list[str]]]:
    try:
        raw = base64.b64decode(encoded, validate=True)
        check(0 < len(raw) <= MAX_FILE)
        if fmt == "csv":
            reader = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
            rows: list[list[str]] = []
            for row in reader:
                check(len(rows) <= MAX_ROWS and len(row) <= MAX_COLS)
                rows.append(row)
        else:
            rows = sheet(raw)
        check(2 <= len(rows) <= MAX_ROWS + 1)
        headers = [h.strip() for h in rows.pop(0)]
        check(1 <= len(headers) <= MAX_COLS and len(set(h.casefold() for h in headers)) == len(headers))
        check(all(0 < len(h.encode("utf-16-le")) <= 240 and h.isprintable() for h in headers))
        for row in rows:
            check(len(row) <= len(headers) and all(len(v) <= 512 and "\x00" not in v for v in row))
            row.extend([""] * (len(headers) - len(row)))
        return headers, rows
    except (
        ValueError,
        RuntimeError,
        KeyError,
        IndexError,
        OverflowError,
        NotImplementedError,
        csv.Error,
        zipfile.BadZipFile,
        xml.ParseError,
        OSError,
        EOFError,
        zlib.error,
    ):
        raise ApiError(400, "invalid_request", "Check file format, headers and size.") from None
