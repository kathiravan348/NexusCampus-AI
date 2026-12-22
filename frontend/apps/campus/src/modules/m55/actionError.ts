import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM55Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Maps an M55 write error to a fixed message key; never echoes amounts, references or names (V-7). */
export function m55ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m55.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m55.action.conflict";
    if (error.status === 403) return "m55.action.forbidden";
    if (error.status === 404) return "m55.action.notFound";
    if (error.status === 422 || error.status === 400) return "m55.action.invalid";
  }
  return "m55.action.failed";
}

/** True when the server rejected a write with HTTP 409 Conflict. */
export function isConflictError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 409;
}

const SPENDING_LIMIT_KEYS = {
  blocked: "m55.limit.blocked",
  daily: "m55.limit.daily",
  weekly: "m55.limit.weekly",
} as const satisfies Record<"blocked" | "daily" | "weekly", MessageKey>;

export type SpendingLimitReason = keyof typeof SPENDING_LIMIT_KEYS;

/** Returns the spending-limit refusal code on a 409 `spending_limit` detail, or `null` otherwise. */
export function spendingLimitReason(error: unknown): SpendingLimitReason | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  for (const detail of error.error.details ?? []) {
    if (
      detail.path === "spending_limit" &&
      (detail.message === "blocked" || detail.message === "daily" || detail.message === "weekly")
    ) {
      return detail.message;
    }
  }
  return null;
}

/** Maps a spending-limit refusal code to its fixed message key. */
export function spendingLimitKey(reason: SpendingLimitReason): MessageKey {
  return SPENDING_LIMIT_KEYS[reason];
}

/** Extracts 422 field paths (and top-level segments) without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  const paths = new Set<string>();
  for (const detail of error.error.details ?? []) {
    if (!detail.path) continue;
    paths.add(detail.path);
    const root = detail.path.split(".")[0];
    if (root) paths.add(root);
  }
  return paths;
}

/** Number of minor-unit fractional digits for an ISO currency code (e.g. USD 2, JPY 0, KWD 3). */
export function currencyDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

/**
 * Parses a non-negative decimal major-unit price string into exact integer minor units.
 * Returns `null` when empty, malformed, negative, or with too many decimal places.
 */
export function parseMajorUnits(raw: string, currency: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const digits = currencyDigits(currency);
  const [whole = "0", frac = ""] = trimmed.split(".");
  if (frac.length > digits) return null;
  const minor = Number(whole + frac.padEnd(digits, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Formats integer minor units as a plain major-unit string for pre-filling numeric inputs. */
export function minorToMajorInput(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  if (digits === 0) return String(minor);
  return (minor / 10 ** digits).toFixed(digits);
}
