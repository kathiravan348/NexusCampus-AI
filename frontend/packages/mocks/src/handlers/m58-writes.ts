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
const REQUEST = "m58.requisition.create";
const REQUEST_OR_MANAGE = [REQUEST, MANAGE];
const MANAGE_ONLY = [MANAGE];

type Context = {
  tenantId: string;
  staffId: string;
  manager: boolean;
  at: string;
  today: string;
  id: unknown;
};
type Result = { body: JsonBodyType; status?: number; managerOnly?: boolean };
const replays = new WeakMap<object, Map<string, Result>>();

function invalid(...paths: string[]): never {
  throw new ApiFailure(
    "invalid_request",
    paths.map((path) => ({ path, message: "Invalid procurement field" })),
  );
}

function post<Input>(
  path: string,
  schema: z.ZodType<Input>,
  allowed: readonly string[],
  action: (ctx: Context, input: Input) => Result,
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

      const table = mockDb.purchaseRequisitions;
      let cache = replays.get(table);
      if (!cache) replays.set(table, (cache = new Map()));
      const key = JSON.stringify([tenantId, userId, new URL(request.url).pathname, header]);
      const manager = permissions.has(MANAGE);
      const replay = cache.get(key);
      if (replay) {
        if (replay.managerOnly && !manager) throw new ApiFailure("forbidden");
        return HttpResponse.json(replay.body, { status: replay.status ?? 200 });
      }

      const parsed = schema.safeParse(raw);
      if (!parsed.success)
        invalid(...parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
      const result = action(
        {
          tenantId,
          staffId: staff.id,
          manager,
          at: now.toISOString(),
          today,
          id: params["id"],
        },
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

function nextNumber(rows: readonly { number: string }[], base: string) {
  const numbers = new Set(rows.map((row) => row.number));
  const prefix =
    rows
      .find((row) => row.number.startsWith(base) && /-\d+$/.test(row.number))
      ?.number.replace(/\d+$/, "") ?? base;
  let sequence = 1;
  const format = (value: number) => prefix + String(value).padStart(3, "0");
  while (numbers.has(format(sequence))) sequence += 1;
  return format(sequence);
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
  ({ tenantId, staffId, manager, id, at }, { status }) => {
    const rows = mockDb.purchaseRequisitions;
    const index = rows.findIndex((row) => row.tenantId === tenantId && row.id === id);
    const row = found(rows[index]);
    const own = row.requestedByStaffProfileId === staffId;
    if (!own && !manager) throw new ApiFailure("not_found");
    if (status === "submitted") {
      if (!own) throw new ApiFailure("forbidden");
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
    return { body: updated, managerOnly: !own };
  },
);

const decideRequisition = post(
  "/purchase-requisitions/:id/decision",
  PurchaseRequisitionDecisionInputSchema,
  MANAGE_ONLY,
  ({ tenantId, staffId, id, at }, { decision, note }) => {
    const rows = mockDb.purchaseRequisitions;
    const index = rows.findIndex((row) => row.tenantId === tenantId && row.id === id);
    const row = found(rows[index]);
    if (row.status !== "submitted" || row.requestedByStaffProfileId === staffId)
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
    if (
      prices.size !== requisition.lines.length ||
      requisition.lines.some((line) => !prices.has(line.lineNo))
    )
      invalid("lines");
    const totalAmount = requisition.lines.reduce(
      (sum, line) => sum + (prices.get(line.lineNo) ?? 0) * line.quantity,
      0,
    );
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
  ({ tenantId, staffId, id, at }, { decision, chosenQuoteId }) => {
    const rows = mockDb.procurementQuoteComparisons;
    const index = rows.findIndex((row) => row.tenantId === tenantId && row.id === id);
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
);

export const m58WriteHandlers = [
  createRequisition,
  setRequisitionStatus,
  decideRequisition,
  recordVendorQuote,
  decideComparison,
];
