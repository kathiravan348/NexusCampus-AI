import { PlacementFileSchema, PlacementFileUploadRequestSchema } from "@nexus/contracts";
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
import {
  completedFile,
  fileState,
  objectKey,
  sha256Hex,
  signedFetch,
  signedUpload,
  storageHandlers,
} from "./m67-file-store";
import { ownLearners, staffProfileId } from "./m67";
import { API_BASE } from "./route";
import { appendAudit } from "./write";

const SUBMIT = "m67.application.submit";
const MANAGE = "m67.placement.manage";

export function invalid(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

function actors(viewer: Viewer) {
  return {
    learner: viewer.permissions.has(SUBMIT) ? [...ownLearners(viewer)][0] : undefined,
    staff: viewer.permissions.has(MANAGE) ? staffProfileId(viewer) : null,
  };
}

async function run(request: Request, handler: (viewer: Viewer) => Promise<Response>) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M67")) throw new ApiFailure("module_disabled");
    const state = fileState();
    const work = state.tail.then(() => handler(viewer));
    state.tail = work.catch(() => undefined);
    return await work;
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    if (error instanceof Response) return error;
    throw error;
  }
}

function audit(viewer: Viewer, action: string, targetId: string, fields: string[]) {
  return appendAudit(viewer, {
    module: "M67",
    action,
    targetType: "placementFile",
    targetId,
    fields,
  });
}

function initiate(request: Request) {
  return run(request, async (viewer) => {
    const { learner, staff } = actors(viewer);
    if (!learner && !staff) throw new ApiFailure("forbidden");
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key)) throw invalid("Idempotency-Key");
    const raw = await request.text();
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw invalid("body");
    }
    const kind =
      typeof body === "object" && body !== null && "kind" in body ? body.kind : undefined;
    if ((kind === "resume" && !learner) || (kind === "offer_letter" && !staff))
      throw new ApiFailure("forbidden");
    const hash = await sha256Hex(new TextEncoder().encode(raw));
    const state = fileState();
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const replay = state.replays.get(replayKey);
    if (replay) {
      if (replay.hash !== hash) throw new ApiFailure("conflict");
      return HttpResponse.json(replay.response, { status: 201 });
    }
    const parsed = PlacementFileUploadRequestSchema.safeParse(body);
    if (!parsed.success)
      throw invalid(...parsed.error.issues.map((i) => i.path.join(".") || "body"));
    const input = parsed.data;
    const resume = input.kind === "resume";
    const actor = resume ? learner : staff;
    if (!actor) throw new ApiFailure("forbidden");
    const application = mockDb.placementApplications.find(
      (row) =>
        row.tenantId === viewer.tenantId &&
        row.id === input.applicationId &&
        row.status === "selected",
    );
    const learnerId = resume ? learner : application?.learnerId;
    if (!learnerId) throw invalid("applicationId");
    const pending = {
      id: crypto.randomUUID(),
      tenantId: viewer.tenantId,
      userId: viewer.userId,
      input,
      learnerId,
      uploadedByProfileId: actor,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    const response = signedUpload(pending);
    await audit(viewer, resume ? SUBMIT : MANAGE, pending.id, [
      "kind",
      "learnerId",
      "applicationId",
      "contentType",
      "sizeBytes",
    ]);
    state.pending.set(pending.id, pending);
    state.replays.set(replayKey, { hash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}

function complete(request: Request, id: string) {
  return run(request, async (viewer) => {
    const { learner, staff } = actors(viewer);
    if (!learner && !staff) throw new ApiFailure("forbidden");
    const state = fileState();
    const existing = completedFile(viewer.tenantId, id);
    const pending = state.pending.get(id);
    const kind = existing?.kind ?? pending?.input.kind;
    const actor = kind === "resume" ? learner : staff;
    if (existing) {
      if (
        !actor ||
        existing.uploadedByProfileId !== actor ||
        state.uploaders.get(id) !== viewer.userId
      )
        throw new ApiFailure("not_found");
      return HttpResponse.json(existing);
    }
    if (
      !pending ||
      pending.tenantId !== viewer.tenantId ||
      pending.userId !== viewer.userId ||
      !actor ||
      pending.uploadedByProfileId !== actor
    )
      throw new ApiFailure("not_found");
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
    const row = PlacementFileSchema.parse({
      ...metadata,
      id,
      tenantId: viewer.tenantId,
      learnerId: pending.learnerId,
      uploadedByProfileId: actor,
      completedAt: new Date().toISOString(),
    });
    await audit(viewer, kind === "resume" ? SUBMIT : MANAGE, id, Object.keys(row));
    state.pending.delete(id);
    state.objects.set(key, object);
    state.completed.set(id, row);
    state.uploaders.set(id, viewer.userId);
    return HttpResponse.json(row);
  });
}

function link(request: Request, id: string) {
  return run(request, async (viewer) => {
    const row = completedFile(viewer.tenantId, id);
    const { learner, staff } = actors(viewer);
    if (!row || (!staff && learner !== row.learnerId)) throw new ApiFailure("not_found");
    await audit(viewer, staff ? MANAGE : SUBMIT, id, []);
    return HttpResponse.json(signedFetch(row), { headers: { "Cache-Control": "no-store" } });
  });
}

export function checkResumeFile(tenantId: string, learnerId: string, id: string) {
  const row = completedFile(tenantId, id);
  if (!row || row.kind !== "resume" || row.learnerId !== learnerId) throw invalid("resumeFileId");
}

export function checkOfferLetterFile(tenantId: string, applicationId: string, id: string) {
  const row = completedFile(tenantId, id);
  if (
    !row ||
    row.kind !== "offer_letter" ||
    row.applicationId !== applicationId ||
    mockDb.placementOffers.some(
      (offer) => offer.tenantId === tenantId && offer.offerLetterFileId === id,
    )
  )
    throw invalid("offerLetterFileId");
}

export const m67FileHandlers = [
  http.post(`*${API_BASE}/placement-files/uploads`, ({ request }) => initiate(request)),
  http.post(`*${API_BASE}/placement-files/:id/complete`, ({ request, params }) =>
    complete(request, String(params["id"])),
  ),
  http.get(`*${API_BASE}/placement-files/:id/file`, ({ request, params }) =>
    link(request, String(params["id"])),
  ),
  ...storageHandlers,
];
