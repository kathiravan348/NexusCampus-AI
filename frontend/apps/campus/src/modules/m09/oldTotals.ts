import { CurrencyCodeSchema, type ImportClassTotals } from "@nexus/contracts";
import { minorToMajor } from "../m18/feeForm";

/** Totals of the old system as typed, by `fieldOf`. They stay in this browser tab (NEX-809). */
export type OldTotals = Readonly<Record<string, string>>;

/** `what` is `learners` or a currency; `classId` is `null` for the learners without a class. */
export const fieldOf = (classId: string | null, what: string) => `${classId ?? ""}|${what}`;

const COLUMNS = ["classcode", "learners", "currency", "balanceminor"] as const;

function cellsOf(line: string): string[] {
  return (`${line},`.match(/("([^"]|"")*"|[^,]*),/g) ?? [])
    .map((cell) => cell.slice(0, -1).trim())
    .map((cell) => (/^".*"$/.test(cell) ? cell.slice(1, -1).replaceAll('""', '"') : cell).trim());
}

/**
 * Reads `classCode,learners,currency,balanceMinor`; an empty class code is "without a class". `null` when the file has
 * other columns or a wrong number. `unknown` lists the class codes that this year does not have exactly once.
 */
export function readOldTotals(
  text: string,
  classes: readonly ImportClassTotals[],
): { readonly totals: OldTotals; readonly unknown: readonly string[] } | null {
  const [head = "", ...lines] = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  const names = cellsOf(head).map((cell) => cell.toLowerCase());
  const at = COLUMNS.map((name) => names.indexOf(name));
  if (at.includes(-1) || lines.length === 0 || lines.length > 5000) return null;
  const totals: Record<string, string> = {};
  const unknown = new Set<string>();
  for (const line of lines) {
    const cells = cellsOf(line);
    const [code, learners, currency, balance] = at.map((index) => cells[index] ?? "") as [
      string,
      string,
      string,
      string,
    ];
    if (![learners, balance].every((cell) => /^\d{0,15}$/.test(cell))) return null;
    if (balance !== "" && !CurrencyCodeSchema.safeParse(currency).success) return null;
    const found = classes.filter((row) => (row.code ?? "").toLowerCase() === code.toLowerCase());
    if (code !== "" && found.length !== 1) {
      unknown.add(code);
      continue;
    }
    const classId = found[0]?.classGroupId ?? null;
    if (learners !== "") totals[fieldOf(classId, "learners")] = String(Number(learners));
    if (balance !== "") {
      totals[fieldOf(classId, currency)] = minorToMajor(Number(balance), currency);
    }
  }
  return { totals, unknown: [...unknown] };
}

export function textOf(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Read failed"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });
}
