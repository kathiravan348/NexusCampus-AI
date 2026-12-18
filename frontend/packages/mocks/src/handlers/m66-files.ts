import { TripConsentFileSchema, TripConsentFileUploadRequestSchema } from "@nexus/contracts";
import { http, HttpResponse } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  readViewer,
  tenantDate,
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
} from "./m66-file-store";
import { activeProfile } from "./m53-writes";
import { MANAGE } from "./m66-writes";
import { API_BASE } from "./route";
import { appendAudit } from "./write";

function invalidFileInput(...paths: string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid field" })),
  );
}

function staffId(viewer: Viewer) {
  const today = tenantDate(viewer.tenantId, new Date());
  const staff = mockDb.roleProfiles.find(
    (row) =>
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      activeProfile(viewer.tenantId, today, row),
  );
  if (!staff) throw new ApiFailure("forbidden");
  return staff.id;
}

async function run(
  request: Request,
  handler: (viewer: Viewer, staff: string) => Promise<Response>,
) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M66")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");
    const staff = staffId(viewer);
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

function audit(viewer: Viewer, targetId: string, fields: string[]) {
  return appendAudit(viewer, {
    module: "M66",
    action: MANAGE,
    targetType: "tripConsentFile",
    targetId,
    fields,
  });
}

function initiate(request: Request) {
  return run(request, async (viewer, staff) => {
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key))
      throw invalidFileInput("Idempotency-Key");
    const raw = await request.text();
    const hash = await sha256Hex(new TextEncoder().encode(raw));
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const state = fileState();
    const replay = state.replays.get(replayKey);
    if (replay) {
      if (replay.hash !== hash) throw new ApiFailure("conflict");
      return HttpResponse.json(replay.response, { status: 201 });
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw invalidFileInput("body");
    }
    const parsed = TripConsentFileUploadRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw invalidFileInput(...parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
    }
    const input = parsed.data;
    const trip = mockDb.trips.find(
      (row) => row.tenantId === viewer.tenantId && row.id === input.tripId,
    );
    if (!trip) throw invalidFileInput("tripId");
    if (
      !trip.learnerIds.includes(input.learnerId) ||
      !mockDb.learners.some((row) => row.tenantId === viewer.tenantId && row.id === input.learnerId)
    )
      throw invalidFileInput("learnerId");
    const pending = {
      id: crypto.randomUUID(),
      tenantId: viewer.tenantId,
      staffProfileId: staff,
      input,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    const response = signedUpload(pending);
    await audit(viewer, pending.id, ["tripId", "learnerId", "contentType", "sizeBytes"]);
    state.pending.set(pending.id, pending);
    state.replays.set(replayKey, { hash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}

function complete(request: Request, id: string) {
  return run(request, async (viewer) => {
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
      throw invalidFileInput(...paths);
    }
    const row = TripConsentFileSchema.parse({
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
  return run(request, async (viewer) => {
    const row = completedFile(viewer.tenantId, id);
    if (!row) throw new ApiFailure("not_found");
    await audit(viewer, id, []);
    return HttpResponse.json(signedFetch(row), { headers: { "Cache-Control": "no-store" } });
  });
}

export function checkTripConsentFile(
  tenantId: string,
  tripId: string,
  learnerId: string,
  id: string | null,
) {
  const row = id === null ? undefined : completedFile(tenantId, id);
  if (
    !row ||
    row.tripId !== tripId ||
    row.learnerId !== learnerId ||
    mockDb.tripConsents.some(
      (consent) => consent.tenantId === tenantId && consent.paperFileId === id,
    )
  )
    throw invalidFileInput("paperFileId");
}

export const m66FileHandlers = [
  http.post(`*${API_BASE}/trip-consent-files/uploads`, ({ request }) => initiate(request)),
  http.post(`*${API_BASE}/trip-consent-files/:id/complete`, ({ request, params }) =>
    complete(request, String(params["id"])),
  ),
  http.get(`*${API_BASE}/trip-consent-files/:id/file`, ({ request, params }) =>
    link(request, String(params["id"])),
  ),
  ...storageHandlers,
];
