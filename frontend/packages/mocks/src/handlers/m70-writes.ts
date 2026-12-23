import {
  AlumnusInputSchema,
  AlumnusPatchSchema,
  AlumnusConsentInputSchema,
  AlumnusStatusInputSchema,
  AlumnusSchema,
  AlumniEventInputSchema,
  AlumniEventPatchSchema,
  AlumniEventStatusInputSchema,
  AlumniEventSchema,
} from "@nexus/contracts";
import { ApiFailure, apiError } from "../context";
import { mockDb } from "../db";
import { create, input, tenantRow, update } from "./m53-writes";
import { internationalStaffId } from "./m69-file-store";
import { appendAudit, json, newId, writeRoute } from "./write";

const MANAGE = "m70.alumni.manage";
export interface Context {
  tenantId: string;
  staffId: string;
  permissions: ReadonlySet<string>;
  id: string | undefined;
  raw: unknown;
  now: string;
}
type Result = ReturnType<typeof create>;
interface State {
  rows: Map<string, { row: { id: string }; status: number }>;
  tail: Promise<unknown>;
}
const states = new WeakMap<object, Map<string, State>>();

function tenantState(tenantId: string) {
  let tenants = states.get(mockDb.alumni);
  if (!tenants) {
    tenants = new Map();
    states.set(mockDb.alumni, tenants);
  }
  let state = tenants.get(tenantId);
  if (!state) {
    state = { rows: new Map(), tail: Promise.resolve() };
    tenants.set(tenantId, state);
  }
  return state;
}

function responseRow(row: { id: string }, tenantId: string) {
  if ("consentToContact" in row) {
    const current = mockDb.alumni.find((a) => a.tenantId === tenantId && a.id === row.id);
    if (!current?.consentToContact)
      return AlumnusSchema.parse({ ...row, email: null, phone: null });
  }
  return row;
}

export function writeM70(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result,
) {
  return writeRoute(
    method,
    path,
    { module: "M70", permission },
    async ({ viewer, request, url, params }) => {
      const { tenantId, userId } = viewer;
      const staffId = internationalStaffId(viewer);
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!key)
        return apiError(422, "invalid_request", [
          { path: "Idempotency-Key", message: "Invalid field" },
        ]);
      const replay = JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      const state = tenantState(tenantId);
      const write = state.tail.then(async () => {
        const cached = state.rows.get(replay);
        if (cached) return json(responseRow(cached.row, tenantId), cached.status);
        const result = action({
          tenantId,
          staffId,
          permissions: viewer.permissions,
          id: params["id"],
          raw,
          now: new Date().toISOString(),
        });
        await appendAudit(viewer, {
          module: "M70",
          action: permission,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields,
        });
        result.apply();
        const row = responseRow(result.row, tenantId);
        state.rows.set(replay, { row, status: result.status });
        return json(row, result.status);
      });
      state.tail = write.catch(() => undefined);
      try {
        return await write;
      } catch (error) {
        if (error instanceof Response) return error;
        throw error;
      }
    },
  );
}

function addAlumnus(ctx: Context) {
  const body = input(AlumnusInputSchema, ctx.raw);
  if (body.personId !== null) tenantRow(mockDb.people, ctx.tenantId, body.personId);
  if (body.learnerId !== null) {
    tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
    if (mockDb.alumni.some((a) => a.tenantId === ctx.tenantId && a.learnerId === body.learnerId))
      throw new ApiFailure("conflict");
  }
  const row = input(AlumnusSchema, {
    ...body,
    id: newId("alumnus"),
    tenantId: ctx.tenantId,
    consentToContact: false,
    consentAt: null,
    status: "active",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.alumni, row, "alumnus");
}

function patchAlumnus(ctx: Context) {
  const old = tenantRow(mockDb.alumni, ctx.tenantId, ctx.id);
  const body = input(AlumnusPatchSchema, ctx.raw);
  const row = input(AlumnusSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.alumni, old, row, "alumnus", Object.keys(body));
}

function consent(ctx: Context) {
  const old = tenantRow(mockDb.alumni, ctx.tenantId, ctx.id);
  const body = input(AlumnusConsentInputSchema, ctx.raw);
  if (body.consentToContact && old.status !== "active") throw new ApiFailure("conflict");
  const row = input(AlumnusSchema, {
    ...old,
    ...body,
    consentAt: body.consentToContact ? ctx.now : null,
    updatedAt: ctx.now,
  });
  return update(mockDb.alumni, old, row, "alumnus", ["consentToContact", "consentAt"]);
}

function alumnusStatus(ctx: Context) {
  const old = tenantRow(mockDb.alumni, ctx.tenantId, ctx.id);
  const { status } = input(AlumnusStatusInputSchema, ctx.raw);
  if (old.status === "deceased" || old.status === status) throw new ApiFailure("conflict");
  const row = input(AlumnusSchema, {
    ...old,
    status,
    consentToContact: false,
    consentAt: null,
    updatedAt: ctx.now,
  });
  return update(mockDb.alumni, old, row, "alumnus", ["status", "consentToContact", "consentAt"]);
}

function addEvent(ctx: Context) {
  const body = input(AlumniEventInputSchema, ctx.raw);
  const row = input(AlumniEventSchema, {
    ...body,
    id: newId("alumni-event"),
    tenantId: ctx.tenantId,
    status: "draft",
    createdAt: ctx.now,
  });
  return create(mockDb.alumniEvents, row, "alumniEvent");
}

function patchEvent(ctx: Context) {
  const old = tenantRow(mockDb.alumniEvents, ctx.tenantId, ctx.id);
  if (old.status !== "draft" && old.status !== "published") throw new ApiFailure("conflict");
  const body = input(AlumniEventPatchSchema, ctx.raw);
  const row = input(AlumniEventSchema, { ...old, ...body });
  return update(mockDb.alumniEvents, old, row, "alumniEvent", Object.keys(body));
}

function eventStatus(ctx: Context) {
  const old = tenantRow(mockDb.alumniEvents, ctx.tenantId, ctx.id);
  const body = input(AlumniEventStatusInputSchema, ctx.raw);
  const transitions = {
    draft: ["published", "cancelled"],
    published: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  } satisfies Record<string, string[]>;
  const allowed: readonly string[] = transitions[old.status];
  if (!allowed.includes(body.status)) throw new ApiFailure("conflict");
  const row = input(AlumniEventSchema, { ...old, ...body });
  return update(mockDb.alumniEvents, old, row, "alumniEvent", ["status"]);
}

export const m70WriteHandlers = [
  writeM70("post", "/alumni", MANAGE, addAlumnus),
  writeM70("patch", "/alumni/:id", MANAGE, patchAlumnus),
  writeM70("post", "/alumni/:id/consent", MANAGE, consent),
  writeM70("post", "/alumni/:id/status", MANAGE, alumnusStatus),
  writeM70("post", "/alumni-events", MANAGE, addEvent),
  writeM70("patch", "/alumni-events/:id", MANAGE, patchEvent),
  writeM70("post", "/alumni-events/:id/status", MANAGE, eventStatus),
];
