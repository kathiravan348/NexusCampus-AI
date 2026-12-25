import type { FinancialYear, JournalEntry } from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId } from "./m18Setup";

/* Who may write in the books of an institution, and on which days (NEX-808), as `m19/years.py`. */

export const MANAGE = { module: "M19", permission: "m19.accounts.manage" } as const;

export const keepsBooks = (viewer: Viewer, institutionId: string) =>
  allowedAt(viewer, MANAGE.permission, institutionId, null);

export function enter(viewer: Viewer, institutionId: string) {
  activeStaffId(viewer);
  if (!keepsBooks(viewer, institutionId)) {
    invalid("institutionId", "Institution does not belong to your place");
  }
}

/** A row of a place where the viewer keeps the books. */
export function ownBook<
  T extends { readonly id: string; readonly tenantId: string; readonly institutionId: string },
>(viewer: Viewer, rows: readonly T[], id: string | undefined): T {
  activeStaffId(viewer);
  const row = rows.find((item) => item.id === id && item.tenantId === viewer.tenantId);
  if (!row || !keepsBooks(viewer, row.institutionId)) throw new ApiFailure("not_found");
  return row;
}

/** An entry needs a date in an open year, once the institution has years. */
export function mayBook(institutionId: string, day: string): boolean {
  const years = mockDb.financialYears.filter((row) => row.institutionId === institutionId);
  return (
    years.length === 0 ||
    years.some((row) => row.status === "open" && row.startsOn <= day && row.endsOn >= day)
  );
}

/** The year each opening entry of this demo belongs to, by entry id. */
export const openingOf = new Map<string, string>();

export const openingsOf = (year: FinancialYear): JournalEntry[] =>
  mockDb.journalEntries.filter((row) => openingOf.get(row.id) === year.id);
