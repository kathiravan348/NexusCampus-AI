import {
  ProcurementQuoteComparisonDecisionInputSchema,
  ProcurementQuoteComparisonSchema,
  PurchaseRequisitionDecisionInputSchema,
  PurchaseRequisitionInputSchema,
  PurchaseRequisitionSchema,
  PurchaseRequisitionStatusInputSchema,
  VendorQuoteInputSchema,
  VendorQuoteSchema,
} from "@nexus/contracts";
import { http, HttpResponse, type JsonBodyType } from "msw";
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
import { API_BASE, found } from "./route";
const MANAGE = "m58.procurement.manage";
const REQUEST_OR_MANAGE = ["m58.requisition.create", MANAGE];
const MANAGE_ONLY = [MANAGE];
type Context = {
  tenantId: string;
  staffId: string;
  personId: string;
  manager: boolean;
  at: string;
  today: string;
  id: unknown;
};
type Result = { body: JsonBodyType; status?: number };
type Replay = { result: Result | ApiFailure; staffId: string };
const replays = new WeakMap<object, Map<string, Replay>>();
export function invalid(...paths: string[]): never {
  throw new ApiFailure(
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid procurement field" })),
  );
}

export function post<Input>(
  path: string,
  schema: z.ZodType<Input>,
  allowed: readonly string[],
  action: (ctx: Context, input: Input) => Result,
  scope?: (ctx: Context) => void,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const { tenantId, userId, personId, permissions } = readViewer(request);
      if (!entitled(tenantId, "M58")) throw new ApiFailure("module_disabled");
      if (!allowed.some((permission) => permissions.has(permission)))
        throw new ApiFailure("forbidden");
      const header = request.headers.get("Idempotency-Key")?.trim();
      const raw: unknown = header ? await request.json().catch(() => undefined) : undefined;
      const now = new Date();
      const today = tenantDate(tenantId, now);
      const staff = ofTenant(mockDb.roleProfiles, tenantId).find(
        (row) =>
          row.kind === "staff" &&
          row.personId === personId &&
          row.status === "active" &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || today <= row.effectiveTo),
      );
      if (!staff) throw new ApiFailure("forbidden");
      if (!header)
        return apiError(400, "invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      const ctx: Context = {
        tenantId,
        staffId: staff.id,
        personId,
        manager: permissions.has(MANAGE),
        at: now.toISOString(),
        today,
        id: params["id"],
      };
      scope?.(ctx);
      const table = mockDb.purchaseRequisitions;
      let cache = replays.get(table);
      if (!cache) replays.set(table, (cache = new Map()));
      const key = JSON.stringify([tenantId, userId, new URL(request.url).pathname, header]);
      const replay = cache.get(key);
      if (replay) {
        if (replay.staffId !== ctx.staffId)
          throw new ApiFailure(ctx.manager ? "forbidden" : "not_found");
        if (replay.result instanceof ApiFailure) throw replay.result;
        return HttpResponse.json(replay.result.body, { status: replay.result.status ?? 200 });
      }
      try {
        const parsed = schema.safeParse(raw);
        if (!parsed.success)
          invalid(...parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
        const result = action(ctx, parsed.data);
        cache.set(key, { result, staffId: staff.id });
        return HttpResponse.json(result.body, { status: result.status ?? 200 });
      } catch (error) {
        if (error instanceof ApiFailure && ["conflict", "invalid_request"].includes(error.code))
          cache.set(key, { result: error, staffId: staff.id });
        throw error;
      }
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      return error.code === "invalid_request"
        ? apiError(422, error.code, error.details)
        : failureResponse(error);
    }
  });
}
export function nextNumber(rows: readonly { number: string }[], base: string) {
  const numbers = new Set(rows.map((row) => row.number));
  const existing = rows.find(({ number }) => number.startsWith(base) && /-\d+$/.test(number));
  const prefix = existing?.number.replace(/\d+$/, "") ?? base;
  for (let sequence = 1; sequence <= 999; sequence += 1) {
    const number = prefix + String(sequence).padStart(3, "0");
    if (!numbers.has(number)) return number;
  }
  throw new ApiFailure("conflict");
}
function rowIndex(rows: readonly { tenantId: string; id: string }[], { tenantId, id }: Context) {
  return rows.findIndex((row) => row.tenantId === tenantId && row.id === id);
}

const createRequisition = post(
  "/purchase-requisitions",
  PurchaseRequisitionInputSchema,
  REQUEST_OR_MANAGE,
  ({ tenantId, staffId, at }, input) => {
    const institution = found(ofTenant(mockDb.institutions, tenantId)[0]);
    const items = ofTenant(mockDb.stockItems, tenantId);
    input.lines.forEach(({ stockItemId }, index) => {
      if (stockItemId !== null && !items.some((item) => item.id === stockItemId))
        invalid(`lines.${index}.stockItemId`);
    });
    const row = PurchaseRequisitionSchema.parse({
      ...input,
      id: crypto.randomUUID(),
      tenantId,
      institutionId: institution.id,
      number: nextNumber(ofTenant(mockDb.purchaseRequisitions, tenantId), "PR-"),
      requestedByStaffProfileId: staffId,
      status: "draft",
      submittedAt: null,
      decidedByStaffProfileId: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.purchaseRequisitions.push(row);
    return { body: row, status: 201 };
  },
);

const setRequisitionStatus = post(
  "/purchase-requisitions/:id/status",
  PurchaseRequisitionStatusInputSchema,
  REQUEST_OR_MANAGE,
  (ctx, { status }) => {
    const { staffId, at } = ctx;
    const rows = mockDb.purchaseRequisitions;
    const index = rowIndex(rows, ctx);
    const row = found(rows[index]);
    if (status === "submitted") {
      if (row.requestedByStaffProfileId !== staffId) throw new ApiFailure("forbidden");
      if (row.status !== "draft") throw new ApiFailure("conflict");
    } else if (row.status !== "draft" && row.status !== "submitted") {
      throw new ApiFailure("conflict");
    }
    // The stored shape requires a timestamp on all non-draft records, including draft cancellations.
    const updated = PurchaseRequisitionSchema.parse({
      ...row,
      status,
      submittedAt: row.submittedAt ?? at,
      updatedAt: at,
    });
    rows[index] = updated;
    return { body: updated };
  },
  (ctx) => {
    const rows = mockDb.purchaseRequisitions;
    const row = found(rows[rowIndex(rows, ctx)]);
    if (!ctx.manager && row.requestedByStaffProfileId !== ctx.staffId)
      throw new ApiFailure("not_found");
  },
);
const decideRequisition = post(
  "/purchase-requisitions/:id/decision",
  PurchaseRequisitionDecisionInputSchema,
  MANAGE_ONLY,
  (ctx, { decision, note }) => {
    const { tenantId, staffId, personId, at } = ctx;
    const rows = mockDb.purchaseRequisitions;
    const index = rowIndex(rows, ctx);
    const row = found(rows[index]);
    const requester = ofTenant(mockDb.roleProfiles, tenantId).find(
      (profile) => profile.id === row.requestedByStaffProfileId && profile.kind === "staff",
    );
    if (row.status !== "submitted" || !requester || requester.personId === personId)
      throw new ApiFailure("conflict");
    const updated = PurchaseRequisitionSchema.parse({
      ...row,
      status: decision,
      decidedByStaffProfileId: staffId,
      decidedAt: at,
      decisionNote: note ?? null,
      updatedAt: at,
    });
    rows[index] = updated;
    return { body: updated };
  },
  (ctx) => found(mockDb.purchaseRequisitions[rowIndex(mockDb.purchaseRequisitions, ctx)]),
);
const recordVendorQuote = post(
  "/vendor-quotes",
  VendorQuoteInputSchema,
  MANAGE_ONLY,
  ({ tenantId, at, today }, input) => {
    const requisition = ofTenant(mockDb.purchaseRequisitions, tenantId).find(
      (row) => row.id === input.requisitionId,
    );
    if (!requisition) invalid("requisitionId");
    const vendor = ofTenant(mockDb.vendors, tenantId).find((row) => row.id === input.vendorId);
    if (!vendor) invalid("vendorId");
    if (requisition.status !== "approved" || vendor.status !== "active")
      throw new ApiFailure("conflict");
    if (input.validUntil < today) invalid("validUntil");
    const prices = new Map(input.lines.map((line) => [line.lineNo, line.unitPrice]));
    if (prices.size !== requisition.lines.length) invalid("lines");
    const totalAmount = requisition.lines.reduce((sum, { lineNo, quantity }) => {
      const price = prices.get(lineNo);
      if (price === undefined) invalid("lines");
      return sum + price * quantity;
    }, 0);
    if (!Number.isSafeInteger(totalAmount)) invalid("lines");
    const quote = VendorQuoteSchema.parse({
      ...input,
      id: crypto.randomUUID(),
      tenantId,
      currency: requisition.currency,
      totalAmount,
      fileId: null,
      receivedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    mockDb.vendorQuotes.push(quote);
    return { body: quote, status: 201 };
  },
);

const decideComparison = post(
  "/procurement-quote-comparisons/:id/decision",
  ProcurementQuoteComparisonDecisionInputSchema,
  MANAGE_ONLY,
  (ctx, { decision, chosenQuoteId }) => {
    const { tenantId, staffId, at } = ctx;
    const rows = mockDb.procurementQuoteComparisons;
    const index = rowIndex(rows, ctx);
    const row = found(rows[index]);
    if (row.decision !== "pending") throw new ApiFailure("conflict");
    if (
      chosenQuoteId != null &&
      (chosenQuoteId === row.recommendedQuoteId ||
        !row.rankedQuoteIds.includes(chosenQuoteId) ||
        !ofTenant(mockDb.vendorQuotes, tenantId).some(
          (quote) => quote.id === chosenQuoteId && quote.requisitionId === row.requisitionId,
        ))
    )
      invalid("chosenQuoteId");
    const updated = ProcurementQuoteComparisonSchema.parse({
      ...row,
      decision,
      chosenQuoteId: chosenQuoteId ?? null,
      decidedByStaffProfileId: staffId,
      decidedAt: at,
    });
    rows[index] = updated;
    return { body: updated };
  },
  (ctx) =>
    found(mockDb.procurementQuoteComparisons[rowIndex(mockDb.procurementQuoteComparisons, ctx)]),
);
export const m58WriteHandlers = [
  createRequisition,
  setRequisitionStatus,
  decideRequisition,
  recordVendorQuote,
  decideComparison,
];
