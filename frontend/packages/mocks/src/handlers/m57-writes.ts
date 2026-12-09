import {
  AssetSchema,
  AssetStatusInputSchema,
  StockCountInputSchema,
  StockCountLineInputSchema,
  StockCountLineSchema,
  StockCountSchema,
  StockCountStatusInputSchema,
  StockMovementInputSchema,
  StockMovementSchema,
  StockReorderDecisionInputSchema,
  StockReorderSuggestionSchema,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import type { z } from "zod";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { applyStockCountCorrections, applyStockMovements, inventoryRow, onHandAt } from "./m57";
import { API_BASE, found } from "./route";

const MANAGE = "m57.inventory.manage";
const COUNT = "m57.stockcount.record";
const uuid = () => globalThis.crypto.randomUUID();

type Context = {
  tenantId: string;
  staffId: string;
  at: string;
  manager: boolean;
  id: unknown;
};
type Result = { body: JsonBodyType; status?: number; managerOnly?: boolean };
const replays = new WeakMap<object, Map<string, Result>>();

function invalid(...paths: string[]): never {
  throw new ApiFailure(
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid inventory field" })),
  );
}

function check(condition: unknown, code: "conflict" | "forbidden"): asserts condition {
  if (!condition) throw new ApiFailure(code);
}

function activeStaff(tenantId: string, date: string) {
  return ofTenant(mockDb.roleProfiles, tenantId).filter(
    (row) =>
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= date &&
      (row.effectiveTo === null || row.effectiveTo >= date),
  );
}

function post<Input>(
  path: string,
  schema: z.ZodType<Input>,
  counter: boolean,
  action: (ctx: Context, input: Input) => Result,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const { tenantId, userId, personId, permissions } = readViewer(request);
      if (!entitled(tenantId, "M57")) throw new ApiFailure("module_disabled");
      const manager = permissions.has(MANAGE);
      check(manager || (counter && permissions.has(COUNT)), "forbidden");
      const now = new Date();
      const today = tenantDate(tenantId, now);
      const staff = activeStaff(tenantId, today).find((row) => row.personId === personId);
      check(staff, "forbidden");
      const header = request.headers.get("Idempotency-Key")?.trim();
      if (!header)
        return apiError(400, "invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      const raw: unknown = await request.json().catch(() => undefined);
      const table = mockDb.stockMovements;
      let cache = replays.get(table);
      if (!cache) replays.set(table, (cache = new Map()));
      const key = JSON.stringify([tenantId, userId, new URL(request.url).pathname, header]);
      const replay = cache.get(key);
      if (replay) {
        check(!replay.managerOnly || manager, "forbidden");
        return HttpResponse.json(replay.body, { status: replay.status ?? 200 });
      }
      const parsed = schema.safeParse(raw);
      if (!parsed.success)
        invalid(...parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
      const result = action(
        { tenantId, staffId: staff.id, at: new Date().toISOString(), manager, id: params["id"] },
        parsed.data,
      );
      cache.set(key, result);
      return HttpResponse.json(result.body, { status: result.status ?? 200 });
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      return error.code === "invalid_request"
        ? apiError(422, error.code, error.details)
        : failureResponse(error);
    }
  });
}

function requireStore(tenantId: string, id: string, field: string) {
  if (!inventoryRow(mockDb.inventoryStores, tenantId, id)?.active) invalid(field);
}

const recordMovement = post("/stock-movements", StockMovementInputSchema, false, (ctx, input) => {
  const { tenantId, staffId, at } = ctx;
  const existing = ofTenant(mockDb.stockMovements, tenantId).find(
    (row) => row.clientId === input.clientId,
  );
  if (existing) return { body: existing };
  requireStore(tenantId, input.storeId, "storeId");
  if (!inventoryRow(mockDb.stockItems, tenantId, input.stockItemId)?.active) invalid("stockItemId");
  if (input.counterpartStoreId !== null)
    requireStore(tenantId, input.counterpartStoreId, "counterpartStoreId");
  if (
    input.issuedToStaffProfileId !== null &&
    inventoryRow(mockDb.roleProfiles, tenantId, input.issuedToStaffProfileId)?.kind !== "staff"
  )
    invalid("issuedToStaffProfileId");
  const parsed = StockMovementSchema.safeParse({
    ...input,
    id: uuid(),
    tenantId,
    recordedByStaffProfileId: staffId,
    createdAt: at,
  });
  if (!parsed.success) invalid("occurredAt");
  const movement = parsed.data;
  const movements = [movement];
  if (movement.counterpartStoreId !== null)
    movements.push(
      StockMovementSchema.parse({
        ...movement,
        id: uuid(),
        clientId: uuid(),
        kind: "transfer_in",
        storeId: movement.counterpartStoreId,
        counterpartStoreId: movement.storeId,
      }),
    );
  applyStockMovements(movements);
  return { body: movement, status: 201 };
});

const createCount = post(
  "/stock-counts",
  StockCountInputSchema,
  false,
  ({ tenantId, at }, input) => {
    requireStore(tenantId, input.storeId, "storeId");
    const body = StockCountSchema.parse({
      ...input,
      id: uuid(),
      tenantId,
      status: "planned",
      startedAt: null,
      submittedByStaffProfileId: null,
      submittedAt: null,
      approvedByStaffProfileId: null,
      approvedAt: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.stockCounts.push(body);
    return { body, status: 201 };
  },
);

const setCountStatus = post(
  "/stock-counts/:id/status",
  StockCountStatusInputSchema,
  true,
  (ctx, { status }) => {
    const { id, tenantId, staffId, manager, at } = ctx;
    const managerOnly = status === "approved" || status === "cancelled";
    check(!managerOnly || manager, "forbidden");
    const count = found(inventoryRow(mockDb.stockCounts, tenantId, id));
    const next = { ...count, status, updatedAt: at };
    switch (status) {
      case "counting":
        check(count.status === "planned", "conflict");
        next.startedAt = at;
        break;
      case "submitted":
        check(count.status === "counting", "conflict");
        next.submittedByStaffProfileId = staffId;
        next.submittedAt = at;
        break;
      case "approved":
        check(
          count.status === "submitted" && count.submittedByStaffProfileId !== staffId,
          "conflict",
        );
        next.approvedByStaffProfileId = staffId;
        next.approvedAt = at;
        break;
      case "cancelled":
        check(count.status === "planned" || count.status === "counting", "conflict");
        break;
    }
    const body = StockCountSchema.parse(next);
    if (status === "approved") applyStockCountCorrections(count, staffId, at);
    mockDb.stockCounts[mockDb.stockCounts.indexOf(count)] = body;
    return { body, managerOnly };
  },
);

const recordLine = post(
  "/stock-count-lines",
  StockCountLineInputSchema,
  true,
  ({ tenantId, staffId, at }, input) => {
    const lines = ofTenant(mockDb.stockCountLines, tenantId);
    const replay = lines.find((row) => row.clientId === input.clientId);
    if (replay) return { body: replay };
    const count = inventoryRow(mockDb.stockCounts, tenantId, input.stockCountId);
    if (!count) invalid("stockCountId");
    check(count.status === "counting", "conflict");
    if (!inventoryRow(mockDb.stockItems, tenantId, input.stockItemId)) invalid("stockItemId");
    check(
      !lines.some(
        (line) => line.stockCountId === count.id && line.stockItemId === input.stockItemId,
      ),
      "conflict",
    );
    const expectedQuantity = onHandAt(tenantId, count.storeId, input.stockItemId);
    const variance = input.countedQuantity - expectedQuantity;
    if (variance !== 0 && input.note === null) invalid("note");
    const parsed = StockCountLineSchema.safeParse({
      ...input,
      id: uuid(),
      tenantId,
      expectedQuantity,
      variance,
      countedByStaffProfileId: staffId,
      createdAt: at,
    });
    if (!parsed.success) invalid("countedAt");
    mockDb.stockCountLines.push(parsed.data);
    return { body: parsed.data, status: 201 };
  },
);

const decideReorder = post(
  "/stock-reorder-suggestions/:id/decision",
  StockReorderDecisionInputSchema,
  false,
  ({ id, tenantId, staffId, at }, input) => {
    const suggestion = found(inventoryRow(mockDb.stockReorderSuggestions, tenantId, id));
    check(suggestion.decision === "pending", "conflict");
    const body = StockReorderSuggestionSchema.parse({
      ...suggestion,
      ...input,
      decidedByStaffProfileId: staffId,
      decidedAt: at,
    });
    mockDb.stockReorderSuggestions[mockDb.stockReorderSuggestions.indexOf(suggestion)] = body;
    return { body };
  },
);

const setAssetStatus = post(
  "/assets/:id/status",
  AssetStatusInputSchema,
  false,
  ({ id, tenantId, at }, input) => {
    const asset = found(inventoryRow(mockDb.assets, tenantId, id));
    check(asset.status !== "disposed", "conflict");
    if (input.disposedOn !== null && input.disposedOn < asset.purchasedOn) invalid("disposedOn");
    const body = AssetSchema.parse({ ...asset, ...input, updatedAt: at });
    mockDb.assets[mockDb.assets.indexOf(asset)] = body;
    return { body };
  },
);

export const m57WriteHandlers = [
  recordMovement,
  createCount,
  setCountStatus,
  recordLine,
  decideReorder,
  setAssetStatus,
];
