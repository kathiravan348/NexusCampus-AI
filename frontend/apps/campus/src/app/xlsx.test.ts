import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { xlsxFile } from "./xlsx";

/** Reads the parts back through the central directory, as a spreadsheet does. */
function partsOf(file: Uint8Array): Record<string, string> {
  const bytes = Buffer.from(file);
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
  const parts: Record<string, string> = {};
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    const local = bytes.readUInt32LE(at + 42);
    expect(bytes.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    expect(bytes.readUInt16LE(at + 10)).toBe(0);
    expect(bytes.readUInt32LE(at + 16)).toBe(crc32(data));
    parts[name] = data.toString("utf8");
    at += 46 + nameLength;
  }
  expect(at).toBe(end);
  return parts;
}

describe("xlsxFile", () => {
  it("makes a readable workbook that keeps every text as text", () => {
    const parts = partsOf(
      xlsxFile([
        ["=1+1", 74.9, null],
        ["மீனா <&> \u0001\ud800x", 0],
      ]),
    );
    expect(Object.keys(parts)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    const sheet = parts["xl/worksheets/sheet1.xml"]!;
    const xml = new DOMParser().parseFromString(sheet, "application/xml");
    expect(xml.querySelector("parsererror")).toBeNull();
    const rows = [...xml.querySelectorAll("row")].map((row) =>
      [...row.children].map((c) => [c.getAttribute("t"), c.textContent]),
    );
    expect(rows).toEqual([
      [
        ["inlineStr", "=1+1"],
        [null, "74.9"],
        [null, ""],
      ],
      [
        ["inlineStr", "மீனா <&> x"],
        [null, "0"],
      ],
    ]);
    expect(sheet).not.toContain("<f>");
  });
});
