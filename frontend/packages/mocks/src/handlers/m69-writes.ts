import {
  InternationalProfileInputSchema,
  InternationalProfilePatchSchema,
  InternationalProfileSchema,
  VisaRecordInputSchema,
  VisaRecordPatchSchema,
  VisaRecordSchema,
} from "@nexus/contracts";
import { ApiFailure, apiError } from "../context";
import { mockDb } from "../db";
import { create, input, tenantRow, update } from "./m53-writes";
import { checkFileIds, fileState, internationalStaffId } from "./m69-file-store";
import { m69FileHandlers } from "./m69-files";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m69.international.manage";
export const DECIDE = "m69.transfer.decide";
export interface Context {
  tenantId: string;
  staffId: string;
  id: string | undefined;
  raw: unknown;
  now: string;
}
type Result = ReturnType<typeof create>;
const states = new WeakMap<
  object,
  {
    rows: Map<string, { row: { id: string }; status: number }>;
  }
>();

export function writeM69(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result,
) {
  return writeRoute(
    method,
    path,
    { module: "M69", permission },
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
      let state = states.get(mockDb.internationalProfiles);
      if (!state) {
        state = { rows: new Map() };
        states.set(mockDb.internationalProfiles, state);
      }
      const { rows } = state;
      const files = fileState();
      const write = files.tail.then(async () => {
        const cached = rows.get(replay);
        if (cached) return json(cached.row, cached.status);
        const result = action({
          tenantId,
          staffId,
          id: params["id"],
          raw,
          now: new Date().toISOString(),
        });
        await appendAudit(viewer, {
          module: "M69",
          action: permission,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields,
        });
        result.apply();
        rows.set(replay, { row: result.row, status: result.status });
        return json(result.row, result.status);
      });
      const tail = write.catch(() => undefined);
      files.tail = tail;
      try {
        return await write;
      } catch (error) {
        if (error instanceof Response) return error;
        throw error;
      }
    },
  );
}

function addProfile(ctx: Context) {
  const body = input(InternationalProfileInputSchema, ctx.raw);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  if (
    mockDb.internationalProfiles.some(
      (p) => p.tenantId === ctx.tenantId && p.learnerId === body.learnerId,
    )
  )
    throw new ApiFailure("conflict");
  const row = input(InternationalProfileSchema, {
    ...body,
    id: newId("international-profile"),
    tenantId: ctx.tenantId,
    passportFileIds: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.internationalProfiles, row, "internationalProfile");
}

function patchProfile(ctx: Context) {
  const old = tenantRow(mockDb.internationalProfiles, ctx.tenantId, ctx.id);
  const body = input(InternationalProfilePatchSchema, ctx.raw);
  checkFileIds(
    ctx.tenantId,
    old.learnerId,
    old.passportFileIds,
    body.passportFileIds,
    "passport",
    "passportFileIds",
  );
  const row = input(InternationalProfileSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.internationalProfiles, old, row, "internationalProfile", Object.keys(body));
}

function addVisa(ctx: Context) {
  const body = input(VisaRecordInputSchema, ctx.raw);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  if (
    !mockDb.internationalProfiles.some(
      (p) => p.tenantId === ctx.tenantId && p.learnerId === body.learnerId,
    )
  )
    throw new ApiFailure("not_found");
  const row = input(VisaRecordSchema, {
    ...body,
    id: newId("visa-record"),
    tenantId: ctx.tenantId,
    fileIds: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.visaRecords, row, "visaRecord");
}

function patchVisa(ctx: Context) {
  const old = tenantRow(mockDb.visaRecords, ctx.tenantId, ctx.id);
  const body = input(VisaRecordPatchSchema, ctx.raw);
  const transitions: Record<string, string[]> = {
    planned: ["applied"],
    applied: ["granted", "refused"],
    granted: ["expired"],
    refused: [],
    expired: [],
  };
  if (
    body.status !== undefined &&
    body.status !== old.status &&
    !transitions[old.status]?.includes(body.status)
  )
    throw new ApiFailure("conflict");
  checkFileIds(ctx.tenantId, old.learnerId, old.fileIds, body.fileIds, "visa", "fileIds");
  const row = input(VisaRecordSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.visaRecords, old, row, "visaRecord", Object.keys(body));
}

export const m69WriteHandlers = [
  writeM69("post", "/international-profiles", MANAGE, addProfile),
  writeM69("patch", "/international-profiles/:id", MANAGE, patchProfile),
  writeM69("post", "/visa-records", MANAGE, addVisa),
  writeM69("patch", "/visa-records/:id", MANAGE, patchVisa),
  ...m69FileHandlers,
];
