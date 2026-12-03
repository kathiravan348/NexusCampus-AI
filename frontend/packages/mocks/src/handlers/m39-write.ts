import type { Hold, LibraryCopy, Loan } from "@nexus/contracts";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { m39Scope } from "./m39";

/**
 * Shared plumbing for the M39 circulation writes (NEX-291): deny order, the borrowers a viewer may act for,
 * `Idempotency-Key` replay keys and 422 bodies that never echo the input.
 */

const READ = "m39.library.read";
const MANAGE = "m39.circulation.manage";
const INVALID_FIELD = "Invalid library field";
export const DAY_MS = 24 * 60 * 60 * 1000;

type Profile = (typeof mockDb.roleProfiles)[number];
type CirculationRow = Loan | Hold | LibraryCopy;
export const writeKeys = new WeakMap<CirculationRow, Set<string>>();

export function isActiveProfile(row: Profile, today: string): boolean {
  return (
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function field(raw: unknown, name: string): unknown {
  return typeof raw === "object" && raw !== null
    ? (raw as Record<string, unknown>)[name]
    : undefined;
}

export function invalidFields(paths: readonly string[]): Response {
  const details = paths.map((path) => ({ path: path || "body", message: INVALID_FIELD }));
  return apiError(422, "invalid_request", details);
}

export function invalidBody(error: {
  issues: readonly { path: readonly PropertyKey[] }[];
}): Response {
  return invalidFields(error.issues.map((issue) => issue.path.join(".")));
}

/** Swaps `previous` for `next` in its table, keeping the replay keys already stored on the row. */
export function replace<T extends CirculationRow>(
  rows: T[],
  previous: T,
  next: T,
  key?: string,
): T {
  const keys = writeKeys.get(previous) ?? new Set<string>();
  if (key !== undefined) keys.add(key);
  writeKeys.set(next, keys);
  rows[rows.indexOf(previous)] = next;
  return next;
}

export function insert<T extends CirculationRow>(rows: T[], row: T, key: string): T {
  writeKeys.set(row, new Set([key]));
  rows.push(row);
  return row;
}

export interface WriteContext {
  viewer: Viewer;
  staffId: string | null;
  manager: boolean;
  /** Borrower profiles this viewer may act for. */
  borrowers: ReadonlySet<string>;
  today: string;
  now: Date;
  raw: unknown;
  key: () => string;
}

export async function writeM39(
  request: Request,
  needsManager: boolean,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M39")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(READ)) throw new ApiFailure("forbidden");

    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const profiles = ofTenant(mockDb.roleProfiles, viewer.tenantId);
    const staff = profiles.find(
      (row) =>
        row.kind === "staff" && row.personId === viewer.personId && isActiveProfile(row, today),
    );
    const manager = viewer.permissions.has(MANAGE) && staff !== undefined;
    if (needsManager && !manager) throw new ApiFailure("forbidden");

    const scope = m39Scope(viewer);
    const activeIds = new Set(
      profiles.filter((row) => isActiveProfile(row, today)).map((row) => row.id),
    );
    const borrowers = manager
      ? scope.allowedForHistory
      : new Set([...scope.ownProfileIds].filter((id) => activeIds.has(id)));
    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    const staffId = staff?.id ?? null;
    return action({ viewer, staffId, manager, borrowers, today, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}
