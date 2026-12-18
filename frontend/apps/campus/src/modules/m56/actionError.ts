import type { WalletEntry } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM56Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Maps an M56 write error to a fixed message key; never echoes amounts, references or card digits (V-7). */
export function m56ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m56.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m56.action.conflict";
    if (error.status === 403) return "m56.action.forbidden";
    if (error.status === 404) return "m56.action.notFound";
    if (error.status === 422 || error.status === 400) return "m56.action.invalid";
  }
  return "m56.action.failed";
}

/** Extracts 422 field paths from an `ApiRequestError` without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Number of minor-unit fractional digits for an ISO currency code (e.g. USD 2, JPY 0, KWD 3). */
export function currencyDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/**
 * Parses a decimal major-unit amount string into exact integer minor units.
 * Returns `null` when empty, malformed, too many decimal places, or negative when disallowed.
 */
export function parseMajorUnits(
  raw: string,
  currency: string,
  options?: { readonly allowNegative?: boolean },
): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const pattern = options?.allowNegative ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(trimmed)) return null;
  const digits = currencyDigits(currency);
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole = "0", frac = ""] = unsigned.split(".");
  if (frac.length > digits) return null;
  const minor = Number(whole + frac.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  return negative ? (minor === 0 ? 0 : -minor) : minor;
}

/** Formats integer minor units as a plain major-unit string for pre-filling numeric inputs. */
export function minorToMajorInput(minor: number | null, currency: string): string {
  if (minor === null) return "";
  const digits = currencyDigits(currency);
  if (digits === 0) return String(minor);
  return (minor / 10 ** digits).toFixed(digits);
}

export type ManualEntryKind = "adjustment" | "refund" | "reversal";
export type EntryFieldErrors = Partial<Record<"amount" | "reversesEntryId", MessageKey>>;

/** Maps Zod or 422 field paths for manual wallet ledger entries to fixed message keys. */
export function mapEntryPaths(paths: ReadonlySet<string>, kind: ManualEntryKind): EntryFieldErrors {
  const next: EntryFieldErrors = {};
  if (paths.has("amount")) {
    next.amount =
      kind === "refund" ? "m56.entry.add.refundPositive" : "m56.entry.add.amountInvalid";
  }
  if (paths.has("reversesEntryId")) next.reversesEntryId = "m56.entry.add.reversesRequired";
  return next;
}

/** Returns wallet ledger entries that have not already been reversed by another entry. */
export function reversibleEntriesOf(entries: readonly WalletEntry[]): readonly WalletEntry[] {
  const reversed = new Set(
    entries.map((entry) => entry.reversesEntryId).filter((id): id is string => id !== null),
  );
  return entries.filter((entry) => !reversed.has(entry.id));
}
