import {
  ResearchEthicsApprovalSchema,
  ResearchEthicsDecisionInputSchema,
  ResearchGrantInputSchema,
  ResearchGrantOutcomeInputSchema,
  ResearchGrantSchema,
  ResearchGrantSubmitInputSchema,
  ResearchProjectInputSchema,
  ResearchProjectSchema,
  ResearchProjectStatusInputSchema,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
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

const MANAGE = "m71.research.manage";
const ETHICS_DECIDE = "m71.ethics.decide";
const INVALID = "Invalid research field";
const PROJECT_NEXT: Readonly<Record<string, readonly string[]>> = {
  proposed: ["active", "withdrawn"],
  active: ["completed", "withdrawn"],
};

type JsonObject = Extract<JsonBodyType, Record<string, unknown>>;
type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };
type IssueError = { issues: readonly { path: readonly PropertyKey[] }[] };
type SafeResult<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: IssueError };
type WriteContext = {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly at: string;
  readonly raw: unknown;
  readonly key: string;
};
type WriteStore = {
  readonly replays: Map<string, ReplayEntry>;
  readonly clientIds: Map<string, string>;
};

const writeStore = new WeakMap<object, WriteStore>();
/** The mock DB replaces the key array on reset, discarding its replay and deduplication state. */
function store(): WriteStore {
  const existing = writeStore.get(mockDb.researchProjects);
  if (existing) return existing;
  const entry: WriteStore = { replays: new Map(), clientIds: new Map() };
  writeStore.set(mockDb.researchProjects, entry);
  return entry;
}

const respond = (key: string, body: JsonBodyType, status = 200) => {
  store().replays.set(key, { status, body });
  return HttpResponse.json(body, { status });
};

const fieldError = (path: string) => apiError(422, "invalid_request", [{ path, message: INVALID }]);
const invalidBody = (err: IssueError) =>
  apiError(
    422,
    "invalid_request",
    err.issues.map((i) => ({ path: i.path.join(".") || "body", message: INVALID })),
  );

const withInput = <T>(
  ctx: WriteContext,
  schema: { safeParse: (value: unknown) => SafeResult<T> },
  run: (data: T, key: string) => Response,
): Response => {
  const parsed = schema.safeParse(ctx.raw);
  return parsed.success ? run(parsed.data, ctx.key) : invalidBody(parsed.error);
};

const tenantRow = <T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  tenantId: string,
  id: unknown,
): T => found(ofTenant(rows, tenantId).find((row) => row.id === id));

function saveUpdate<T extends JsonObject & { updatedAt: string }>(
  rows: T[],
  current: T,
  schema: { parse: (value: unknown) => T },
  patch: Partial<T>,
  ctx: WriteContext,
  key: string,
): Response {
  const next = schema.parse({ ...current, ...patch, updatedAt: ctx.at });
  rows[rows.indexOf(current)] = next;
  return respond(key, next);
}

function createOnce<T extends JsonObject & { id: string; tenantId: string }>(
  rows: T[],
  viewer: Viewer,
  kind: "project" | "grant",
  clientId: string,
  key: string,
  build: () => T | Response,
): Response {
  const dedupeKey = JSON.stringify([kind, viewer.tenantId, viewer.userId, clientId]);
  const id = store().clientIds.get(dedupeKey);
  const existing = id ? ofTenant(rows, viewer.tenantId).find((r) => r.id === id) : undefined;
  if (existing) return respond(key, existing, 200);
  const built = build();
  if (built instanceof Response) return built;
  rows.push(built);
  store().clientIds.set(dedupeKey, built.id);
  return respond(key, built, 201);
}

function activeStaff(tenantId: string, now: Date) {
  const today = tenantDate(tenantId, now);
  return ofTenant(mockDb.roleProfiles, tenantId).filter(
    (p) =>
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
}

function post(
  path: string,
  permission: string,
  action: (ctx: WriteContext, id: unknown) => Response,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      if (!entitled(viewer.tenantId, "M71")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      const pathname = new URL(request.url).pathname;
      const key = JSON.stringify([viewer.tenantId, viewer.userId, pathname, value]);
      const raw: unknown = await request.json().catch(() => undefined);
      const replay = store().replays.get(key);
      if (replay) return HttpResponse.json(replay.body, { status: replay.status });
      const now = new Date();
      return action({ viewer, now, at: now.toISOString(), raw, key }, params["id"]);
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  });
}

function proposeResearchProject(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  const staff = ofTenant(mockDb.roleProfiles, tenantId).filter((p) => p.kind === "staff");
  return withInput(ctx, ResearchProjectInputSchema, ({ clientId, ...fields }, key) => {
    if (fields.team.some((m) => !staff.some((p) => p.id === m.staffProfileId))) {
      return fieldError("team");
    }
    const learnerIds = new Set(ofTenant(mockDb.learners, tenantId).map((l) => l.id));
    if (fields.learnerIds.some((id) => !learnerIds.has(id))) return fieldError("learnerIds");
    return createOnce(mockDb.researchProjects, ctx.viewer, "project", clientId, key, () => {
      const activeIds = new Set(activeStaff(tenantId, ctx.now).map((p) => p.id));
      if (fields.team.some((m) => !activeIds.has(m.staffProfileId))) return fieldError("team");
      if (ofTenant(mockDb.researchProjects, tenantId).some((p) => p.code === fields.code)) {
        throw new ApiFailure("conflict");
      }
      const institution = found(ofTenant(mockDb.institutions, tenantId)[0]);
      return ResearchProjectSchema.parse({
        id: `rpr-${globalThis.crypto.randomUUID()}`,
        tenantId,
        institutionId: institution.id,
        ...fields,
        status: "proposed",
        createdAt: ctx.at,
        updatedAt: ctx.at,
      });
    });
  });
}

function setResearchProjectStatus(ctx: WriteContext, id: unknown): Response {
  const project = tenantRow(mockDb.researchProjects, ctx.viewer.tenantId, id);
  return withInput(ctx, ResearchProjectStatusInputSchema, (data, key) => {
    if (!PROJECT_NEXT[project.status]?.includes(data.status)) throw new ApiFailure("conflict");
    if (data.endOn !== null && data.endOn < project.startOn) return fieldError("endOn");
    const patch = {
      status: data.status,
      endOn: data.status === "completed" ? data.endOn : project.endOn,
    };
    return saveUpdate(mockDb.researchProjects, project, ResearchProjectSchema, patch, ctx, key);
  });
}

function draftResearchGrant(ctx: WriteContext): Response {
  const { tenantId } = ctx.viewer;
  return withInput(ctx, ResearchGrantInputSchema, ({ clientId, ...fields }, key) => {
    const project = tenantRow(mockDb.researchProjects, tenantId, fields.projectId);
    return createOnce(mockDb.researchGrants, ctx.viewer, "grant", clientId, key, () => {
      if (project.status !== "proposed" && project.status !== "active") {
        throw new ApiFailure("conflict");
      }
      return ResearchGrantSchema.parse({
        id: `rgr-${globalThis.crypto.randomUUID()}`,
        tenantId,
        ...fields,
        status: "drafting",
        sponsorReference: null,
        providerKey: null,
        awardedAmount: null,
        submittedAt: null,
        awardedOn: null,
        startsOn: null,
        endsOn: null,
        agreementFileId: null,
        createdAt: ctx.at,
        updatedAt: ctx.at,
      });
    });
  });
}

function submitResearchGrant(ctx: WriteContext, id: unknown): Response {
  const grant = tenantRow(mockDb.researchGrants, ctx.viewer.tenantId, id);
  return withInput(ctx, ResearchGrantSubmitInputSchema, ({ sponsorReference }, key) => {
    if (grant.status !== "drafting") throw new ApiFailure("conflict");
    const patch = { status: "submitted" as const, submittedAt: ctx.at, sponsorReference };
    return saveUpdate(mockDb.researchGrants, grant, ResearchGrantSchema, patch, ctx, key);
  });
}

function recordResearchGrantOutcome(ctx: WriteContext, id: unknown): Response {
  const grant = tenantRow(mockDb.researchGrants, ctx.viewer.tenantId, id);
  return withInput(ctx, ResearchGrantOutcomeInputSchema, ({ outcome, ...award }, key) => {
    if (grant.status !== "submitted") throw new ApiFailure("conflict");
    if (award.awardedAmount !== null && award.awardedAmount > grant.requestedAmount) {
      return fieldError("awardedAmount");
    }
    const patch = { status: outcome, ...award };
    return saveUpdate(mockDb.researchGrants, grant, ResearchGrantSchema, patch, ctx, key);
  });
}

function submitResearchEthics(ctx: WriteContext, id: unknown): Response {
  const rows = mockDb.researchEthicsApprovals;
  const ethics = tenantRow(rows, ctx.viewer.tenantId, id);
  if (ethics.status !== "draft") throw new ApiFailure("conflict");
  const patch = { status: "submitted" as const, submittedAt: ctx.at };
  return saveUpdate(rows, ethics, ResearchEthicsApprovalSchema, patch, ctx, ctx.key);
}

function decideResearchEthics(ctx: WriteContext, id: unknown): Response {
  const { tenantId, personId } = ctx.viewer;
  const profile = activeStaff(tenantId, ctx.now).find((p) => p.personId === personId);
  if (!profile) throw new ApiFailure("forbidden");
  const rows = mockDb.researchEthicsApprovals;
  const ethics = tenantRow(rows, tenantId, id);
  const project = tenantRow(mockDb.researchProjects, tenantId, ethics.projectId);
  const ownProfileIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((p) => p.personId === personId)
      .map((p) => p.id),
  );
  if (project.team.some((member) => ownProfileIds.has(member.staffProfileId))) {
    throw new ApiFailure("forbidden");
  }
  return withInput(ctx, ResearchEthicsDecisionInputSchema, ({ decision, ...fields }, key) => {
    if (ethics.status !== "submitted") throw new ApiFailure("conflict");
    const patch = {
      status: decision,
      decidedByStaffProfileId: profile.id,
      decidedAt: ctx.at,
      ...fields,
    };
    return saveUpdate(rows, ethics, ResearchEthicsApprovalSchema, patch, ctx, key);
  });
}

export const m71WriteHandlers = [
  post("/research-projects", MANAGE, proposeResearchProject),
  post("/research-projects/:id/status", MANAGE, setResearchProjectStatus),
  post("/research-grants", MANAGE, draftResearchGrant),
  post("/research-grants/:id/submit", MANAGE, submitResearchGrant),
  post("/research-grants/:id/outcome", MANAGE, recordResearchGrantOutcome),
  post("/research-ethics-approvals/:id/submit", MANAGE, submitResearchEthics),
  post("/research-ethics-approvals/:id/decision", ETHICS_DECIDE, decideResearchEthics),
];
