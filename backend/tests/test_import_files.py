import base64
import io
import zipfile

import pytest

from nexus.core.errors import ApiError
from nexus.modules.m09.files import parse


def test_csv() -> None:
    assert parse(base64.b64encode(b'a,b\n1,"x,y"').decode(), "csv") == (["a", "b"], [["1", "x,y"]])
    for raw in (b"a,a\n1,2", b"a\n" + b"x" * 513, b"x\n" * 1002, b"a\n1,2", b"a" * 1500001):
        with pytest.raises(ApiError):
            parse(base64.b64encode(raw).decode(), "csv")


def test_excel() -> None:
    def book(value: str) -> str:
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w", compression=zipfile.ZIP_DEFLATED) as z:
            z.writestr(
                "xl/worksheets/sheet1.xml",
                f"""
            <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
            <row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c></row>
            <row r="2"><c r="A2">{value}</c></row></sheetData></worksheet>""",
            )
        return base64.b64encode(data.getvalue()).decode()

    assert parse(book("<v>45</v>"), "xlsx") == (["ID"], [["45"]])
    with pytest.raises(ApiError):
        parse(book("<f>1+1</f>"), "xlsx")
