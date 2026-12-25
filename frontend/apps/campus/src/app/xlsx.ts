/**
 * A small Excel file made in the browser from data a screen already has (NEX-805): one sheet, no library, nothing
 * stored on a server. Every text cell is typed as text, so a name that starts with "=" is never a formula.
 */
export type XlsxCell = string | number | null;

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PART = "application/vnd.openxmlformats-officedocument.spreadsheetml";
export const XLSX_TYPE = `${PART}.sheet`;

const FIXED: Readonly<Record<string, string>> = {
  "[Content_Types].xml":
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/></Types>`,
  "_rels/.rels":
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOC}/officeDocument" ` +
    `Target="xl/workbook.xml"/></Relationships>`,
  "xl/_rels/workbook.xml.rels":
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOC}/worksheet" ` +
    `Target="worksheets/sheet1.xml"/></Relationships>`,
  "xl/workbook.xml":
    `<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets>` +
    `<sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
};

function xmlText(value: string): string {
  return (
    value
      .replace(/\p{Surrogate}/gu, "")
      // eslint-disable-next-line no-control-regex -- XML 1.0 cannot hold these letters
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
  );
}

function cell(value: XlsxCell): string {
  if (value === null) return "<c/>";
  if (typeof value === "number") return `<c><v>${value}</v></c>`;
  return `<c t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
}

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

function numbers(...fields: readonly (readonly [size: 2 | 4, value: number])[]): Uint8Array {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

/** A ZIP file whose parts are stored as they are (method 0), which every spreadsheet reads. */
function zip(parts: Readonly<Record<string, string>>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(parts)) {
    const name = encoder.encode(path);
    const data = encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`,
    );
    const about = [
      [2, 20], // version needed
      [2, 0x0800], // names are UTF-8
      [2, 0], // stored
      [2, 0], // time
      [2, 0x21], // 1 January 1980: the file says nothing about when it was made
      [4, crc32(data)],
      [4, data.length],
      [4, data.length],
      [2, name.length],
      [2, 0],
    ] as const;
    const local = numbers([4, 0x04034b50], ...about);
    directory.push(
      numbers([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]),
      name,
    );
    body.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const count = Object.keys(parts).length;
  const size = directory.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = numbers(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, count],
    [2, count],
    [4, size],
    [4, offset],
    [2, 0],
  );
  const file = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const chunk of [...body, ...directory, end]) {
    file.set(chunk, at);
    at += chunk.length;
  }
  return file;
}

export function xlsxFile(rows: readonly (readonly XlsxCell[])[]): Uint8Array<ArrayBuffer> {
  const data = rows.map((row) => `<row>${row.map(cell).join("")}</row>`).join("");
  return zip({
    ...FIXED,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${MAIN}"><sheetData>${data}</sheetData></worksheet>`,
  });
}

/** Hands the file to the browser's own download; the link stops working right after. */
export function downloadXlsx(name: string, rows: readonly (readonly XlsxCell[])[]): void {
  const url = URL.createObjectURL(new Blob([xlsxFile(rows)], { type: XLSX_TYPE }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
