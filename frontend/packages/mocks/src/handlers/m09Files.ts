/** Browser-only demo parser. Production files are parsed inside the installation. */
function check(ok: boolean): asserts ok {
  if (!ok) throw new Error("Invalid file");
}
function csv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    end = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') {
        value += ch;
        i++;
      } else {
        quoted = false;
        end = true;
      }
    } else if (ch === "," || ch === "\n" || ch === "\r") {
      row.push(value);
      value = "";
      end = false;
      if (ch !== ",") {
        rows.push(row);
        row = [];
        if (ch === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (ch === '"' && !value && !end) quoted = true;
    else {
      check(!end);
      value += ch;
    }
    check(row.length <= 64 && rows.length <= 1001 && value.length <= 512);
  }
  check(!quoted);
  if (row.length || value || end) rows.push([...row, value]);
  return rows;
}
async function excel(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let end = bytes.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  check(end >= 0 && u16(end + 10) <= 256);
  let at = u32(end + 16),
    total = 0;
  const parts = new Map<string, number>();
  for (let i = 0; i < u16(end + 10); i++) {
    check(u32(at) === 0x02014b50);
    const n = u16(at + 28);
    const name = decoder.decode(bytes.slice(at + 46, at + 46 + n));
    total += u32(at + 24);
    check(total <= 8000000 && !parts.has(name) && !name.toLowerCase().includes("vbaproject"));
    parts.set(name, at);
    at += 46 + n + u16(at + 30) + u16(at + 32);
  }
  async function read(path: string) {
    const p = parts.get(path)!;
    const offset = u32(p + 42),
      method = u16(p + 10);
    check(u32(offset) === 0x04034b50 && (method === 0 || method === 8));
    const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
    const data = bytes.slice(start, start + u32(p + 20));
    const size = u32(p + 24);
    check(size <= 8000000);
    const output = new Uint8Array(size);
    if (method === 0) {
      check(size === data.length);
      output.set(data);
    } else {
      const reader = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      let used = 0;
      try {
        for (;;) {
          const piece = await reader.read();
          if (piece.done) break;
          check(used + piece.value.length <= size);
          output.set(piece.value, used);
          used += piece.value.length;
        }
      } finally {
        await reader.cancel();
      }
      check(used === size);
    }
    const text = decoder.decode(output);
    check(!text.includes("<!") && !text.includes("\0"));
    const doc = new DOMParser().parseFromString(text, "application/xml");
    check(!doc.querySelector("parsererror, f"));
    return doc;
  }
  const paths = [...parts.keys()].filter((p) => /^xl\/worksheets\/[^/]+\.xml$/.test(p));
  check(paths.length === 1);
  const strings = parts.has("xl/sharedStrings.xml")
    ? [...(await read("xl/sharedStrings.xml")).querySelectorAll("si")].map(
        (n) => n.textContent ?? "",
      )
    : [];
  const doc = await read(paths[0]!);
  return [...doc.querySelectorAll("sheetData > row")].map((r, i) => {
    check(!r.hasAttribute("r") || Number(r.getAttribute("r")) === i + 1);
    const row: string[] = [];
    for (const cell of r.querySelectorAll("c")) {
      const ref = /^([A-Z]{1,2})(\d+)$/.exec(cell.getAttribute("r") ?? "");
      check(!!ref && Number(ref[2]) === i + 1);
      const index = [...ref[1]!].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0);
      check(index > row.length && index <= 64);
      while (row.length < index - 1) row.push("");
      const type = cell.getAttribute("t") ?? "n",
        v = cell.querySelector("v")?.textContent ?? "";
      check(["s", "inlineStr", "n", "str", "d"].includes(type));
      const value =
        type === "s"
          ? strings[Number(v)]
          : type === "inlineStr"
            ? (cell.querySelector("is")?.textContent ?? "")
            : v;
      check(value !== undefined);
      row.push(value);
    }
    return row;
  });
}
export async function parseFile(content: string, format: string) {
  const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
  check(bytes.length <= 1500000);
  const rows =
    format === "csv"
      ? csv(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
      : await excel(bytes);
  check(rows.length >= 2 && rows.length <= 1001);
  const headers = rows.shift()!.map((h) => h.trim());
  check(
    headers.length > 0 &&
      headers.length <= 64 &&
      new Set(headers.map((h) => h.toLowerCase())).size === headers.length &&
      headers.every((h) => h.length > 0 && h.length <= 120 && !/\p{Cc}/u.test(h)),
  );
  for (const row of rows) {
    check(row.length <= headers.length && row.every((c) => c.length <= 512 && !c.includes("\0")));
    while (row.length < headers.length) row.push("");
  }
  return { headers, rows };
}
