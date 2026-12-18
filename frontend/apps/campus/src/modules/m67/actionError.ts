import type { PlacementDrive, PlacementDriveMode } from "@nexus/contracts";
import { formatMoney, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM67Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Active staff profile id of the signed-in viewer, or null if none. */
export function useOwnStaffProfileId(): string | null {
  const me = useMe();
  return (
    me.data?.roleProfiles.find((row) => row.kind === "staff" && row.status === "active")?.id ?? null
  );
}

/** Whether the signed-in viewer holds an active learner role profile. */
export function useHasLearnerRole(): boolean {
  const me = useMe();
  return (
    me.data?.roleProfiles.some((row) => row.kind === "learner" && row.status === "active") ?? false
  );
}

/**
 * Maps an M67 write error to a fixed message key.
 * Never echoes a learner name or id, CTC, guidance note or résumé text (V-7).
 */
export function m67ErrorKey(
  error: unknown,
  options?: { readonly conflictKey?: MessageKey },
): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m67.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m67.action.conflict";
    if (error.status === 403) return "m67.action.forbidden";
    if (error.status === 404) return "m67.action.notFound";
    if (error.status === 422 || error.status === 400) return "m67.action.invalid";
  }
  return "m67.action.failed";
}

/** Extracts 422 field paths (and top-level segments) without echoing server text. */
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

/** Formats a Date (or offset in hours from now) for an HTML `datetime-local` input. */
export function toLocalDateTimeInput(value: string | number): string {
  const date =
    typeof value === "number" ? new Date(Date.now() + value * 3_600_000) : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Parses an HTML `datetime-local` string to UTC ISO-8601, or null if invalid. */
export function parseLocalDateTimeIso(raw: string): string | null {
  if (!raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export const splitCsv = (raw: string): string[] =>
  raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function parseIntOrNull(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : Number.NaN;
}

export type DriveFieldName =
  "recruiterId" | "title" | "roles" | "opensAt" | "closesAt" | "rounds" | "ctcMax" | "currency";
export type DriveFieldErrors = Partial<Record<DriveFieldName, MessageKey>>;

export interface DriveFormDraft {
  readonly recruiterId: string;
  readonly title: string;
  readonly rolesText: string;
  readonly mode: PlacementDriveMode;
  readonly opensAt: string;
  readonly closesAt: string;
  readonly roundsText: string;
  readonly ctcMinText: string;
  readonly ctcMaxText: string;
  readonly currency: string;
  readonly minGradePct: string;
  readonly yearsText: string;
}

export function buildDriveDraft(
  draft: DriveFormDraft,
  drive?: PlacementDrive,
): { errors: DriveFieldErrors; payload?: Record<string, unknown> } {
  const errors: DriveFieldErrors = {};
  const roles = splitCsv(draft.rolesText);
  const rounds = splitCsv(draft.roundsText);
  const opensIso = parseLocalDateTimeIso(draft.opensAt);
  const closesIso = parseLocalDateTimeIso(draft.closesAt);
  const parsedMin = parseIntOrNull(draft.ctcMinText);
  const parsedMax = parseIntOrNull(draft.ctcMaxText);
  const cleanCur = draft.currency.trim().toUpperCase();

  if (!drive && !draft.recruiterId) errors.recruiterId = "m67.drive.form.recruiterRequired";
  if (!draft.title.trim()) errors.title = "m67.drive.form.titleRequired";
  if (roles.length === 0) errors.roles = "m67.drive.form.rolesRequired";
  if (!opensIso) errors.opensAt = "m67.drive.form.opensAtRequired";
  if (!closesIso || (opensIso && Date.parse(closesIso) <= Date.parse(opensIso))) {
    errors.closesAt = "m67.drive.form.closesAtInvalid";
  }
  if (rounds.length === 0 || new Set(rounds).size !== rounds.length) {
    errors.rounds = "m67.drive.form.roundsInvalid";
  }
  if (
    Number.isNaN(parsedMin) ||
    Number.isNaN(parsedMax) ||
    (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax)
  ) {
    errors.ctcMax = "m67.drive.form.ctcInvalid";
  }
  const hasCtc = parsedMin !== null || parsedMax !== null;
  if (hasCtc && !/^[A-Z]{3}$/.test(cleanCur)) errors.currency = "m67.drive.form.currencyInvalid";
  if (Object.keys(errors).length > 0 || !opensIso || !closesIso) return { errors };

  const gradeNum = draft.minGradePct.trim() ? Number(draft.minGradePct.trim()) : null;
  return {
    errors: {},
    payload: {
      title: draft.title.trim(),
      roles,
      mode: draft.mode,
      opensAt: opensIso,
      closesAt: closesIso,
      eligibility: {
        programmeIds: drive?.eligibility.programmeIds ?? [],
        minGradePointBps:
          gradeNum !== null && Number.isFinite(gradeNum) && gradeNum >= 0 && gradeNum <= 100
            ? Math.round(gradeNum * 100)
            : null,
        graduationYears: splitCsv(draft.yearsText)
          .map(Number)
          .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100),
        maxActiveBacklogs: drive?.eligibility.maxActiveBacklogs ?? null,
      },
      rounds,
      ctcMin: parsedMin,
      ctcMax: parsedMax,
      currency: hasCtc ? cleanCur : null,
    },
  };
}

export function mapDriveServerErrors(err: unknown): DriveFieldErrors {
  const paths = serverFieldPaths(err);
  const next: DriveFieldErrors = {};
  if (paths.has("recruiterId")) next.recruiterId = "m67.drive.form.recruiterRequired";
  if (paths.has("title")) next.title = "m67.drive.form.titleRequired";
  if (paths.has("roles")) next.roles = "m67.drive.form.rolesRequired";
  if (paths.has("opensAt")) next.opensAt = "m67.drive.form.opensAtRequired";
  if (paths.has("closesAt")) next.closesAt = "m67.drive.form.closesAtInvalid";
  if (paths.has("rounds")) next.rounds = "m67.drive.form.roundsInvalid";
  if (paths.has("ctcMin") || paths.has("ctcMax")) next.ctcMax = "m67.drive.form.ctcInvalid";
  if (paths.has("currency")) next.currency = "m67.drive.form.currencyInvalid";
  return next;
}

export function formatDriveCtc(
  drive: PlacementDrive,
  locale: string,
  t: (key: MessageKey, values?: Record<string, string>) => string,
): string {
  if (drive.currency === null || (drive.ctcMin === null && drive.ctcMax === null)) {
    return t("m67.drive.ctcNotDisclosed");
  }
  if (drive.ctcMin !== null && drive.ctcMax !== null) {
    return t("m67.drive.ctcRange", {
      min: formatMoney(drive.ctcMin, drive.currency, locale),
      max: formatMoney(drive.ctcMax, drive.currency, locale),
    });
  }
  return t("m67.drive.ctcSingle", {
    amount: formatMoney(drive.ctcMin ?? drive.ctcMax ?? 0, drive.currency, locale),
  });
}
