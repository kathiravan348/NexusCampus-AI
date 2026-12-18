import {
  CreditTransferRequestInputSchema,
  CreditTransferSchema,
  InternationalFileSchema,
  InternationalFileUploadRequestSchema,
} from "@nexus/contracts";
import { http, HttpResponse } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  readViewer,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { input, tenantRow } from "./m53-writes";
import {
  checkFileIds,
  completedFile,
  fileState,
  internationalStaffId,
  objectKey,
  referencedFile,
  sha256Hex,
  signedFetch,
  signedUpload,
  storageHandlers,
} from "./m69-file-store";
import { API_BASE } from "./route";
import { appendAudit, newId } from "./write";
const READ = "m69.international.read";
const MANAGE = "m69.international.manage";
const invalid = (...paths: string[]) =>
  apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
async function run(
  request: Request,
  permissions: string[],
  handler: (viewer: Viewer, staff: string) => Promise<Response>,
) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M69")) throw new ApiFailure("module_disabled");
    if (!permissions.some((permission) => viewer.permissions.has(permission)))
      throw new ApiFailure("forbidden");
    const staff = internationalStaffId(viewer);
    const state = fileState();
    const work = state.tail.then(() => handler(viewer, staff));
    state.tail = work.catch(() => undefined);
    return await work;
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    if (error instanceof Response) return error;
    throw error;
  }
}
function audit(viewer: Viewer, targetId: string, fields: string[], action = MANAGE) {
  const targetType = "internationalFile";
  return appendAudit(viewer, { module: "M69", action, targetType, targetId, fields });
}
async function replayInput(request: Request, viewer: Viewer) {
  const key = request.headers.get("Idempotency-Key")?.trim();
  if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key)) throw invalid("Idempotency-Key");
  const raw = await request.text();
  const hash = await sha256Hex(new TextEncoder().encode(raw));
  const path = new URL(request.url).pathname;
  const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, path, key]);
  const replay = fileState().replays.get(replayKey);
  if (replay && replay.hash !== hash) throw new ApiFailure("conflict");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw invalid("body");
  }
  return { replay, replayKey, hash, body };
}
function initiate(request: Request) {
  return run(request, [MANAGE], async (viewer, staff) => {
    const { replay, replayKey, hash, body } = await replayInput(request, viewer);
    if (replay) return HttpResponse.json(replay.response, { status: 201 });
    const data = input(InternationalFileUploadRequestSchema, body);
    if (
      !mockDb.learners.some((row) => row.tenantId === viewer.tenantId && row.id === data.learnerId)
    )
      throw invalid("learnerId");
    const pending = {
      id: crypto.randomUUID(),
      tenantId: viewer.tenantId,
      staffProfileId: staff,
      input: data,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    const response = signedUpload(pending);
    await audit(viewer, pending.id, ["purpose", "learnerId", "contentType", "sizeBytes"]);
    const state = fileState();
    state.pending.set(pending.id, pending);
    state.replays.set(replayKey, { hash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}
function complete(request: Request, id: string) {
  return run(request, [MANAGE], async (viewer) => {
    const state = fileState();
    const existing = completedFile(viewer.tenantId, id);
    if (existing) return HttpResponse.json(existing);
    const pending = state.pending.get(id);
    if (!pending || pending.tenantId !== viewer.tenantId) throw new ApiFailure("not_found");
    const key = objectKey(viewer.tenantId, id);
    const object = state.objects.get(key);
    if (!object) throw new ApiFailure("conflict");
    const { sha256, ...metadata } = pending.input;
    const paths: string[] = [];
    if (object.bytes.byteLength !== metadata.sizeBytes) paths.push("sizeBytes");
    if (object.contentType !== metadata.contentType) paths.push("contentType");
    if ((await sha256Hex(object.bytes)) !== sha256) paths.push("sha256");
    if (paths.length) {
      state.objects.delete(key);
      throw invalid(...paths);
    }
    const row = InternationalFileSchema.parse({
      ...metadata,
      id,
      tenantId: viewer.tenantId,
      uploadedByStaffProfileId: pending.staffProfileId,
      completedAt: new Date().toISOString(),
    });
    await audit(viewer, id, Object.keys(row));
    state.pending.delete(id);
    state.objects.set(key, object);
    state.completed.set(id, row);
    return HttpResponse.json(row);
  });
}
function link(request: Request, id: string) {
  return run(request, [READ, MANAGE], async (viewer) => {
    const row = completedFile(viewer.tenantId, id);
    if (!row) throw new ApiFailure("not_found");
    const permission = referencedFile(viewer.tenantId, id) ? READ : MANAGE;
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    await audit(viewer, id, [], permission);
    return HttpResponse.json(signedFetch(row), { headers: { "Cache-Control": "no-store" } });
  });
}
function requestTransfer(request: Request) {
  return run(request, [MANAGE], async (viewer) => {
    const { replay, replayKey, hash, body } = await replayInput(request, viewer);
    if (replay) return HttpResponse.json(replay.response, { status: 201 });
    const data = input(CreditTransferRequestInputSchema, body);
    const { tenantId } = viewer;
    tenantRow(mockDb.learners, tenantId, data.learnerId);
    if (data.exchangeEnrolmentId !== null) {
      const enrolment = tenantRow(mockDb.exchangeEnrolments, tenantId, data.exchangeEnrolmentId);
      if (enrolment.learnerId !== data.learnerId) throw new ApiFailure("not_found");
    }
    if (data.mappedCourseId !== null) tenantRow(mockDb.subjects, tenantId, data.mappedCourseId);
    const { learnerId, evidenceFileIds } = data;
    checkFileIds(tenantId, learnerId, [], evidenceFileIds, "transfer_evidence", "evidenceFileIds");
    const row = input(CreditTransferSchema, {
      ...data,
      id: newId("credit-transfer"),
      tenantId,
      status: "requested",
      grantedCredits: null,
      decidedByStaffProfileId: null,
      decidedAt: null,
      reason: null,
      createdAt: new Date().toISOString(),
    });
    await appendAudit(viewer, {
      module: "M69",
      action: MANAGE,
      targetType: "creditTransfer",
      targetId: row.id,
      fields: Object.keys(data),
    });
    mockDb.creditTransfers.push(row);
    fileState().replays.set(replayKey, { hash, response: row });
    return HttpResponse.json(row, { status: 201 });
  });
}
export const m69FileHandlers = [
  http.post(`*${API_BASE}/international-files/uploads`, ({ request }) => initiate(request)),
  http.post(`*${API_BASE}/international-files/:id/complete`, ({ request, params }) =>
    complete(request, String(params["id"])),
  ),
  http.get(`*${API_BASE}/international-files/:id/file`, ({ request, params }) =>
    link(request, String(params["id"])),
  ),
  http.post(`*${API_BASE}/credit-transfers`, ({ request }) => requestTransfer(request)),
  ...storageHandlers,
];
