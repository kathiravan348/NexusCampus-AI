import {
  HealthFileSchema,
  MedicationOrderEndInputSchema,
  MedicationOrderInputSchema,
  MedicationOrderSchema,
  HealthFileUploadRequestSchema,
  type HealthFilePurpose,
} from "@nexus/contracts";
import { http, HttpResponse } from "msw";
import {
  ApiFailure,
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
} from "./m61-file-store";
import {
  healthId,
  healthInput,
  invalidHealthInput,
  healthLearner,
  reachableHealthRow,
  RECORD_HEALTH,
  writeM61,
  type HealthWriteContext,
} from "./m61-writes";
import { learnersWithin } from "./m61Places";
import { API_BASE, found } from "./route";
import { appendAudit } from "./write";

const READ = "m61.health.read";
type Permission = typeof READ | typeof RECORD_HEALTH;

function staffId(viewer: Viewer) {
  const today = tenantDate(viewer.tenantId, new Date());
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

async function run(
  request: Request,
  permissions: readonly Permission[],
  handler: (viewer: Viewer, staff: string) => Promise<Response>,
) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M61")) throw new ApiFailure("module_disabled");
    if (!permissions.some((permission) => viewer.permissions.has(permission)))
      throw new ApiFailure("forbidden");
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

function audit(viewer: Viewer, action: Permission, targetId: string, fields: string[]) {
  return appendAudit(viewer, { module: "M61", action, targetType: "healthFile", targetId, fields });
}

function initiate(request: Request) {
  return run(request, [RECORD_HEALTH], async (viewer, staff) => {
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128 || /[^\x20-\x7e]/.test(key))
      throw invalidHealthInput("Idempotency-Key");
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
      throw invalidHealthInput("body");
    }
    const parsed = HealthFileUploadRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw invalidHealthInput(
        ...parsed.error.issues.map((issue) => issue.path.join(".") || "body"),
      );
    }
    const input = parsed.data;
    if (!learnersWithin(viewer, RECORD_HEALTH).has(input.learnerId)) {
      throw invalidHealthInput("learnerId");
    }
    const pending = {
      id: crypto.randomUUID(),
      tenantId: viewer.tenantId,
      staffProfileId: staff,
      input,
      token: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    const response = signedUpload(pending);
    await audit(viewer, RECORD_HEALTH, pending.id, [
      "purpose",
      "learnerId",
      "contentType",
      "sizeBytes",
    ]);
    state.pending.set(pending.id, pending);
    state.replays.set(replayKey, { hash, response });
    return HttpResponse.json(response, { status: 201 });
  });
}

function complete(request: Request, id: string) {
  return run(request, [RECORD_HEALTH], async (viewer) => {
    const state = fileState();
    const existing = completedFile(viewer.tenantId, id);
    const reach = learnersWithin(viewer, RECORD_HEALTH);
    if (existing && reach.has(existing.learnerId)) return HttpResponse.json(existing);
    const pending = state.pending.get(id);
    if (pending?.tenantId !== viewer.tenantId || !reach.has(pending.input.learnerId))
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
      throw invalidHealthInput(...paths);
    }
    const row = HealthFileSchema.parse({
      ...metadata,
      id,
      tenantId: viewer.tenantId,
      uploadedByStaffProfileId: pending.staffProfileId,
      completedAt: new Date().toISOString(),
    });
    await audit(viewer, RECORD_HEALTH, id, Object.keys(row));
    // Revoke the upload form and retain only the verified bytes.
    state.pending.delete(id);
    state.objects.set(key, object);
    state.completed.set(id, row);
    return HttpResponse.json(row);
  });
}

function link(request: Request, id: string) {
  return run(request, [READ, RECORD_HEALTH], async (viewer) => {
    const row = completedFile(viewer.tenantId, id);
    const referenced =
      mockDb.allergies.some(
        (a) => a.tenantId === viewer.tenantId && a.emergencyPlanFileId === id,
      ) ||
      mockDb.immunisations.some((i) => i.tenantId === viewer.tenantId && i.evidenceFileId === id) ||
      mockDb.medicationOrders.some((o) => o.tenantId === viewer.tenantId && o.consentFileId === id);
    if (!row || !learnersWithin(viewer, READ, RECORD_HEALTH).has(row.learnerId))
      throw new ApiFailure("not_found");
    const permission = referenced ? READ : RECORD_HEALTH;
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    if (!learnersWithin(viewer, permission).has(row.learnerId)) throw new ApiFailure("not_found");
    await audit(viewer, permission, id, []);
    return HttpResponse.json(signedFetch(row), { headers: { "Cache-Control": "no-store" } });
  });
}

export function checkHealthFile(
  tenantId: string,
  learnerId: string,
  id: string | null,
  purpose: HealthFilePurpose,
) {
  if (id === null) return;
  const row = completedFile(tenantId, id);
  if (row?.learnerId !== learnerId || row.purpose !== purpose)
    throw invalidHealthInput(
      {
        allergy_plan: "emergencyPlanFileId",
        immunisation_evidence: "evidenceFileId",
        medication_consent: "consentFileId",
      }[purpose],
    );
}

function addMedicationOrder(ctx: HealthWriteContext) {
  const body = healthInput(MedicationOrderInputSchema, ctx.raw);
  if (!healthLearner(ctx, body.learnerId)) throw new ApiFailure("not_found");
  const earliest = new Date(tenantDate(ctx.tenantId, ctx.now));
  earliest.setUTCDate(earliest.getUTCDate() - 7);
  if (body.startsOn < earliest.toISOString().slice(0, 10)) throw invalidHealthInput("startsOn");
  checkHealthFile(ctx.tenantId, body.learnerId, body.consentFileId, "medication_consent");
  const now = ctx.now.toISOString();
  const row = healthInput(MedicationOrderSchema, {
    ...body,
    id: healthId("medication-order"),
    tenantId: ctx.tenantId,
    createdByStaffProfileId: ctx.staffProfileId,
    createdAt: now,
    updatedAt: now,
  });
  return {
    status: 201 as const,
    row,
    targetType: "medicationOrder",
    fields: Object.keys(row),
    apply: () => mockDb.medicationOrders.push(row),
  };
}

function endMedicationOrder(ctx: HealthWriteContext, id: string | undefined) {
  const orders = mockDb.medicationOrders;
  const order = found(reachableHealthRow(orders, ctx, id));
  const body = healthInput(MedicationOrderEndInputSchema, ctx.raw);
  const today = tenantDate(ctx.tenantId, ctx.now);
  if (order.endsOn !== null && order.endsOn < today) throw new ApiFailure("conflict");
  if (
    body.endsOn < today ||
    body.endsOn < order.startsOn ||
    (order.endsOn !== null && body.endsOn > order.endsOn)
  ) {
    throw invalidHealthInput("endsOn");
  }
  const row = { ...order, endsOn: body.endsOn, updatedAt: ctx.now.toISOString() };
  return {
    status: 200 as const,
    row,
    targetType: "medicationOrder",
    fields: ["endsOn", "updatedAt"],
    apply: () => {
      orders[orders.indexOf(order)] = row;
    },
  };
}

export const m61FileHandlers = [
  writeM61("post", "/medication-orders", [RECORD_HEALTH], "required", addMedicationOrder, true),
  writeM61(
    "post",
    "/medication-orders/:id/end",
    [RECORD_HEALTH],
    "required",
    endMedicationOrder,
    true,
  ),
  http.post(`*${API_BASE}/health-files/uploads`, ({ request }) => initiate(request)),
  http.post(`*${API_BASE}/health-files/:id/complete`, ({ request, params }) =>
    complete(request, String(params["id"])),
  ),
  http.get(`*${API_BASE}/health-files/:id/file`, ({ request, params }) =>
    link(request, String(params["id"])),
  ),
  ...storageHandlers,
];
