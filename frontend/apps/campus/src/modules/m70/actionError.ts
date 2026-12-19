import { type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

export function useM70Permission(permission: string): boolean {
  return useMe().data?.permissions.includes(permission) ?? false;
}

/** Use fixed keys for errors, including server validation (V-7). */
export function m70ErrorKey(
  error: unknown,
  conflict: MessageKey = "m70.action.conflict",
): MessageKey {
  if (!navigator.onLine) return "m70.page.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 403) return "m70.action.forbidden";
    if (error.status === 404) return "m70.action.notFound";
    if (error.status === 422 || error.status === 400) return "m70.action.invalid";
  }
  return "m70.action.failed";
}

export function serverFields(error: unknown): string[] {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return [];
  return (error.error.details ?? []).map((detail) => detail.path?.split(".")[0] ?? "");
}

export function minorFactor(currency: string): number {
  try {
    const digits = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits;
    return 10 ** (digits ?? 2);
  } catch {
    return 100;
  }
}

export function minor(value: string, currency: string): number {
  const amount = Number(value) * minorFactor(currency);
  const rounded = Math.round(amount);
  return value.trim() && Math.abs(amount - rounded) < 0.000001 ? rounded : NaN;
}

export function utc(value: string): string {
  const date = new Date(value + "Z");
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}
