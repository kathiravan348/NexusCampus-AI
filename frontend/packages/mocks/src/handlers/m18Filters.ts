import type { FeeInvoice } from "@nexus/contracts";
import { ApiFailure } from "../context";

/** The invoice waits for money. */
export const isOpen = (row: FeeInvoice) =>
  (row.status === "issued" || row.status === "part_paid") && row.total > row.paid;

/** A filter with fixed values; any other one is a mistake of the caller, not an empty list. */
export function oneOf(url: URL, key: string, allowed: readonly string[]): string | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null || allowed.includes(value)) return value;
  throw new ApiFailure("invalid_request", [{ path: key, message: "Invalid filter value" }]);
}
