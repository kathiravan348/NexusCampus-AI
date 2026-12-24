import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, NeedsConnectionError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM54Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

const isAllergyRefusal = (error: unknown, path: "allergy_check" | "allergy_block") =>
  error instanceof ApiRequestError &&
  error.status === 409 &&
  (error.error.details ?? []).some((detail) => detail.path === path);

/** True when a till sale matches an allergy that a person may still confirm. */
export function isAllergyCheckConflict(error: unknown): boolean {
  return isAllergyRefusal(error, "allergy_check");
}

/**
 * Maps an M54 write error to a fixed message key.
 * Never echoes server message text, amounts, allergens, reasons, card digits or names (V-7).
 */
export function m54ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m54.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m54.action.conflict";
    if (error.status === 403) return "m54.action.forbidden";
    if (error.status === 404) return "m54.action.notFound";
    if (error.status === 422 || error.status === 400) return "m54.action.invalid";
  }
  return "m54.action.failed";
}

const SPENDING_LIMIT_KEYS = {
  blocked: "m54.limit.blocked",
  daily: "m54.limit.daily",
  weekly: "m54.limit.weekly",
} as const satisfies Record<"blocked" | "daily" | "weekly", MessageKey>;

export type SpendingLimitReason = keyof typeof SPENDING_LIMIT_KEYS;

/** Returns the spending-limit refusal code on a 409 `spending_limit` detail, or `null` otherwise. */
export function spendingLimitReason(error: unknown): SpendingLimitReason | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  for (const { path, message } of error.error.details ?? []) {
    if (path !== "spending_limit") continue;
    if (message === "blocked" || message === "daily" || message === "weekly") return message;
  }
  return null;
}

/** Maps a spending-limit refusal code to its fixed message key. */
export function spendingLimitKey(reason: SpendingLimitReason): MessageKey {
  return SPENDING_LIMIT_KEYS[reason];
}

/** Error text of a till sale: the allergy block, the limit that stopped it, the pre-order, then the generic text. */
export function saleErrorKey(error: unknown, withPreOrder: boolean): MessageKey {
  if (error instanceof NeedsConnectionError) return "m54.sale.record.allergyOffline";
  if (isAllergyRefusal(error, "allergy_block")) return "m54.sale.record.allergyBlocked";
  const reason = spendingLimitReason(error);
  if (reason) return spendingLimitKey(reason);
  if (withPreOrder && error instanceof ApiRequestError && error.status === 409)
    return "m54.sale.record.preOrderConflict";
  return m54ErrorKey(error, { allowOffline: true });
}

/** Extracts 422 field paths from an `ApiRequestError` without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Number of fractional digits for an ISO currency (defaults to 2). */
export function currencyDecimals(currency: string): number {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** Parses a non-negative major-unit price string into integer minor units, or `null` if invalid. */
export function parseMajorToMinor(raw: string, currency: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const decimals = currencyDecimals(currency);
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(value)) return null;
  const [whole = "0", frac = ""] = value.split(".");
  const padded = frac.padEnd(decimals, "0");
  const minor = Number(whole) * 10 ** decimals + (decimals > 0 ? Number(padded) : 0);
  return Number.isSafeInteger(minor) && minor >= 0 ? minor : null;
}

/** Formats integer minor units as a major-unit input value for editing. */
export function formatMinorInput(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  return (minor / 10 ** decimals).toFixed(decimals);
}

/** Today's calendar date (`YYYY-MM-DD`) in `timeZone`. */
export function todayIsoDate(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Toggles a value in an array while preserving uniqueness. */
export function toggleValue<T>(list: readonly T[], value: T, checked: boolean): T[] {
  if (checked) return list.includes(value) ? [...list] : [...list, value];
  return list.filter((entry) => entry !== value);
}
