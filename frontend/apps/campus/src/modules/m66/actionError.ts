import { TripVersionInputSchema, type TripVersion } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM66Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/**
 * Maps an M66 write error to a fixed message key.
 * Never echoes a learner/guardian name or id, amount, provider reference, hazard or medical text (V-7).
 */
export function m66ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean; readonly conflictKey?: MessageKey },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m66.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m66.action.conflict";
    if (error.status === 403) return "m66.action.forbidden";
    if (error.status === 404) return "m66.action.notFound";
    if (error.status === 422 || error.status === 400) return "m66.action.invalid";
  }
  return "m66.action.failed";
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

export function toLocalInput(offsetHours: number): string {
  const date = new Date(Date.now() + offsetHours * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isoToLocalInput(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return toLocalInput(24);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseLocalIso(raw: string): string | null {
  if (!raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export type VerField =
  | "departsAt"
  | "returnsAt"
  | "destination"
  | "itinerary"
  | "costPerLearner"
  | "currency"
  | "changeSummary";

export type VersionDraft = {
  departsAt: string;
  returnsAt: string;
  destination: string;
  stopAt: string;
  stopPlace: string;
  stopActivity: string;
  costMinor: string;
  currency: string;
  changeSummary: string;
};

export function initialVersion(base?: TripVersion, defaultCurrency = "GBP"): VersionDraft {
  const stop = base?.itinerary[0];
  return {
    departsAt: base ? isoToLocalInput(base.departsAt) : toLocalInput(24),
    returnsAt: base ? isoToLocalInput(base.returnsAt) : toLocalInput(31),
    destination: base?.destination ?? "",
    stopAt: stop ? isoToLocalInput(stop.at) : toLocalInput(25),
    stopPlace: stop?.place ?? "",
    stopActivity: stop?.activity ?? "",
    costMinor: String(base?.costPerLearner ?? 0),
    currency: base?.currency ?? defaultCurrency,
    changeSummary: "",
  };
}

export function validateVersion(v: VersionDraft, requireSummary: boolean) {
  const errors: Partial<Record<VerField, MessageKey>> = {};
  const departsIso = parseLocalIso(v.departsAt);
  const returnsIso = parseLocalIso(v.returnsAt);
  const stopIso = parseLocalIso(v.stopAt);
  const cost = Number(v.costMinor.trim() === "" ? "NaN" : v.costMinor);
  const cur = v.currency.trim().toUpperCase();
  if (!departsIso) errors.departsAt = "m66.version.form.timeRequired";
  if (!returnsIso || (departsIso && Date.parse(returnsIso) <= Date.parse(departsIso)))
    errors.returnsAt = "m66.version.form.returnsAfterDeparts";
  if (!v.destination.trim()) errors.destination = "m66.version.form.destinationRequired";
  if (!stopIso || !v.stopPlace.trim() || !v.stopActivity.trim())
    errors.itinerary = "m66.version.form.itineraryInvalid";
  if (!Number.isInteger(cost) || cost < 0) errors.costPerLearner = "m66.version.form.costInvalid";
  if (!/^[A-Z]{3}$/.test(cur)) errors.currency = "m66.version.form.currencyInvalid";
  if (requireSummary && !v.changeSummary.trim())
    errors.changeSummary = "m66.version.form.changeSummaryRequired";
  if (Object.keys(errors).length > 0 || !departsIso || !returnsIso || !stopIso)
    return { ok: false as const, errors };
  const parsed = TripVersionInputSchema.safeParse({
    departsAt: departsIso,
    returnsAt: returnsIso,
    destination: v.destination.trim(),
    itinerary: [{ at: stopIso, place: v.stopPlace.trim(), activity: v.stopActivity.trim() }],
    costPerLearner: cost,
    currency: cur,
    changeSummary: requireSummary ? v.changeSummary.trim() : null,
  });
  return parsed.success
    ? { ok: true as const, data: parsed.data }
    : { ok: false as const, errors: {} };
}
