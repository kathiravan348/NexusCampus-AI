import {
  ElectiveRegistrationSchema,
  PathAdviceSchema,
  RegistrationDecisionInputSchema,
  type ElectiveRegistration,
  type PathAdvice,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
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
import { API_BASE, found } from "./route";

/**
 * M42 registrar writes (NEX-292, D109): confirm, waitlist or reject an elective registration, and mark AI degree-path
 * advice as reviewed (a human action, A-4). Staff only: learners cannot submit or withdraw a registration here.
 */

const REGISTRATION_READ = "m42.registration.read";
const AUDIT_READ = "m42.audit.read";
const DECIDE = "m42.registration.decide";
const INVALID_FIELD = "Invalid higher education field";

type Profile = (typeof mockDb.roleProfiles)[number];
type WriteRow = ElectiveRegistration | PathAdvice;
const writeKeys = new WeakMap<WriteRow, Set<string>>();

interface WriteContext {
  viewer: Viewer;
  staffId: string;
  now: string;
  raw: unknown;
  key: () => string;
}

function isActiveStaff(row: Profile, personId: string, today: string): boolean {
  return (
    row.kind === "staff" &&
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

/** Swaps `previous` for `next` in its table and stores the replay key on the new row. */
function replace<T extends WriteRow>(rows: T[], previous: T, next: T, key: string): T {
  const keys = writeKeys.get(previous) ?? new Set<string>();
  keys.add(key);
  writeKeys.set(next, keys);
  rows[rows.indexOf(previous)] = next;
  return next;
}

async function writeM42(
  request: Request,
  readPermission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M42")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(readPermission)) throw new ApiFailure("forbidden");
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find((row) =>
      isActiveStaff(row, viewer.personId, today),
    );
    if (!viewer.permissions.has(DECIDE) || !staff) throw new ApiFailure("forbidden");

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
    return action({ viewer, staffId: staff.id, now: now.toISOString(), raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function decideRegistration(ctx: WriteContext, registrationId: unknown): Response {
  const registration = found(
    ofTenant(mockDb.electiveRegistrations, ctx.viewer.tenantId).find(
      (row) => row.id === registrationId,
    ),
  );
  const key = ctx.key();
  if (writeKeys.get(registration)?.has(key)) return HttpResponse.json(registration);

  const parsed = RegistrationDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { status } = parsed.data;
  const window = ofTenant(mockDb.registrationWindows, ctx.viewer.tenantId).find(
    (row) => row.id === registration.windowId,
  );
  const open = registration.status === "submitted" || registration.status === "waitlisted";
  const stillWaiting = registration.status === "waitlisted" && status === "waitlisted";
  if (!open || stillWaiting || !window || window.status === "draft") {
    throw new ApiFailure("conflict");
  }

  const decided = status !== "waitlisted";
  const next = ElectiveRegistrationSchema.parse({
    ...registration,
    status,
    decidedByStaffProfileId: decided ? ctx.staffId : null,
    decidedAt: decided ? ctx.now : null,
  });
  return HttpResponse.json(replace(mockDb.electiveRegistrations, registration, next, key));
}

function reviewAdvice(ctx: WriteContext, adviceId: unknown): Response {
  const advice = found(
    ofTenant(mockDb.pathAdvice, ctx.viewer.tenantId).find((row) => row.id === adviceId),
  );
  const key = ctx.key();
  if (writeKeys.get(advice)?.has(key)) return HttpResponse.json(advice);
  if (advice.status !== "draft") throw new ApiFailure("conflict");
  const reviewed = PathAdviceSchema.parse({
    ...advice,
    status: "reviewed",
    reviewedByStaffProfileId: ctx.staffId,
    reviewedAt: ctx.now,
  });
  return HttpResponse.json(replace(mockDb.pathAdvice, advice, reviewed, key));
}

export const m42DecisionHandlers = [
  http.post(`*${API_BASE}/elective-registrations/:id/decision`, ({ request, params }) =>
    writeM42(request, REGISTRATION_READ, (ctx) => decideRegistration(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/path-advice/:id/review`, ({ request, params }) =>
    writeM42(request, AUDIT_READ, (ctx) => reviewAdvice(ctx, params["id"])),
  ),
];
