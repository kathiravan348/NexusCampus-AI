import type { ModuleId } from "@nexus/contracts";
import type { z } from "zod";
import { apiError, ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, type RouteContext } from "./route";
import { appendAudit, json, writeRoute } from "./write";

/*
 * One pattern for the Stage 7 online writes (NEX-763): right → active staff profile → `Idempotency-Key` → action →
 * audit entry with field names only → apply. The same key from the same person returns the first answer again.
 */

export interface OnlineWrite {
  readonly viewer: Viewer;
  readonly staffId: string;
  readonly id: string;
  readonly now: string;
  /** The body parsed by `schema`, or 422 `invalid_request` with field paths only. */
  readonly input: <T>(schema: z.ZodType<T>) => T;
}
export interface OnlineWriteResult {
  readonly row: { readonly id: string };
  readonly targetType: string;
  readonly fields: readonly string[];
  readonly status?: 200 | 201;
  /** What to answer when it is more than the row itself. */
  readonly body?: unknown;
  /** The answer holds a secret: it is never kept, and the same request again is refused with 409. */
  readonly once?: boolean;
  readonly apply: () => void;
}

/** Answers already given, per database: a reset database starts empty. */
const answers = new WeakMap<object, Map<string, { body: unknown; status: number }>>();

/** A refused body: 422 with field paths only, as the server answers; never the values that were sent. */
export class BadBody extends Error {
  constructor(readonly paths: readonly string[]) {
    super("Invalid body");
  }
}

export function activeStaffId(viewer: Viewer): string {
  const today = tenantDate(viewer.tenantId);
  const staff = mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === viewer.tenantId &&
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!staff) throw new ApiFailure("forbidden");
  return staff.id;
}

/** The viewer's own row, or 404: another tenant's row looks the same as no row. */
export function ownRow<T extends { readonly id: string; readonly tenantId: string }>(
  rows: readonly T[],
  viewer: Viewer,
  id: string,
): T {
  return found(rows.find((row) => row.tenantId === viewer.tenantId && row.id === id));
}

export function onlineWrite(
  method: "post" | "patch" | "delete",
  path: string,
  options: {
    readonly module: ModuleId;
    /** Null: about the person themselves; then `action` names it in the audit log. */
    readonly permission: string | null;
    readonly action?: string;
  },
  action: (ctx: OnlineWrite) => OnlineWriteResult,
) {
  const run = async ({ viewer, request, params, url }: RouteContext): Promise<Response> => {
    const staffId = activeStaffId(viewer);
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key) throw new BadBody(["Idempotency-Key"]);
    const raw: unknown = await request.json().catch(() => undefined);
    const known = answers.get(mockDb.roleProfiles) ?? new Map();
    answers.set(mockDb.roleProfiles, known);
    const answerKey = JSON.stringify([viewer.tenantId, viewer.userId, method, url.pathname, key]);
    const before = known.get(answerKey);
    if (before?.status === 409) throw new ApiFailure("conflict");
    if (before) return json(before.body, before.status);
    const result = action({
      viewer,
      staffId,
      id: params["id"] ?? "",
      now: new Date().toISOString(),
      input: (schema) => {
        const parsed = schema.safeParse(raw);
        if (parsed.success) return parsed.data;
        throw new BadBody(parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
      },
    });
    const status = result.status ?? 200;
    const body = result.body ?? result.row;
    known.set(answerKey, result.once ? { body: null, status: 409 } : { body, status });
    result.apply();
    await appendAudit(viewer, {
      module: options.module,
      action: options.action ?? options.permission ?? options.module,
      targetType: result.targetType,
      targetId: result.row.id,
      fields: result.fields,
    });
    return json(body, status);
  };
  return writeRoute(method, path, options, async (ctx) => {
    try {
      return await run(ctx);
    } catch (error) {
      if (!(error instanceof BadBody)) throw error;
      const details = error.paths.map((path) => ({ path, message: "Invalid value" }));
      return apiError(422, "invalid_request", details);
    }
  });
}

/** Puts `row` in the place of the row with the same id. */
export function replaceRow<T extends { readonly id: string }>(rows: readonly T[], row: T): T[] {
  return rows.map((old) => (old.id === row.id ? row : old));
}
