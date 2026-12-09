import {
  ApiErrorSchema,
  ProcurementQuoteComparisonSchema,
  PurchaseRequisitionSchema,
  VendorQuoteSchema,
  type PurchaseRequisitionInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  PURCHASE_REQUISITION as PR,
  QUOTE_COMPARISON,
  STOCK_ITEM,
  TENANT,
  USER,
  VENDOR,
} from "../fixtures";
import { server } from "../node";
const requisitions = "/purchase-requisitions";
const requisitionStatus = (id: string) => `${requisitions}/${id}/status`;
const requisitionDecision = (id: string) => `${requisitions}/${id}/decision`;
const comparisonDecision = (id: string) => `/procurement-quote-comparisons/${id}/decision`;
const draft: PurchaseRequisitionInput = {
  purpose: "Request purpose supplied by staff",
  currency: "GBP",
  lines: [
    {
      lineNo: 1,
      stockItemId: STOCK_ITEM.rvPaper,
      description: "Private first line",
      quantity: 4,
      estimatedUnitCost: 30,
    },
    {
      lineNo: 2,
      stockItemId: null,
      description: "Private second line",
      quantity: 2,
      estimatedUnitCost: 20,
    },
  ],
};
const note = "Private decision note";
function post(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  key: string = crypto.randomUUID(),
  tenantId: string = TENANT.riverside,
) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

async function expectFailure(response: Response, status: number, path?: string) {
  expect(response.status).toBe(status);
  const raw = await response.text();
  const failure = ApiErrorSchema.parse(JSON.parse(raw));
  if (path)
    expect(failure.error.details).toContainEqual({ path, message: "Invalid procurement field" });
  for (const text of [draft.purpose, ...draft.lines.map((line) => line.description), note])
    expect(raw).not.toContain(text);
}
async function createDraft(userId: string = USER.rvTom) {
  const response = await post(requisitions, draft, userId);
  expect(response.status).toBe(201);
  return PurchaseRequisitionSchema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
describe("M58 requisition writes", () => {
  it("lets a teacher submit their own two-line draft and a manager decide once", async () => {
    const row = await createDraft();
    expect(row).toMatchObject({ number: "PR-RV-003", status: "draft", lines: draft.lines });
    const submitted = await post(requisitionStatus(row.id), { status: "submitted" }, USER.rvTom);
    expect(submitted.status).toBe(200);
    expect(PurchaseRequisitionSchema.parse(await submitted.json()).submittedAt).not.toBeNull();
    await expectFailure(
      await post(requisitionDecision(row.id), { decision: "approved" }, USER.rvTom),
      403,
    );
    await expectFailure(
      await post(requisitionDecision(row.id), { decision: "rejected" }),
      422,
      "note",
    );
    const approved = await post(requisitionDecision(row.id), { decision: "approved", note });
    expect(approved.status).toBe(200);
    expect(PurchaseRequisitionSchema.parse(await approved.json())).toMatchObject({
      status: "approved",
      decisionNote: note,
      decidedAt: expect.any(String),
    });
    await expectFailure(await post(requisitionDecision(row.id), { decision: "approved" }), 409);
  });
  it("hides another teacher's record and denies self-approval", async () => {
    const other = await fetch(`http://localhost/api/v1${requisitions}/${PR.rvSouthPaper}`, {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: USER.rvTom },
    });
    await expectFailure(other, 404);
    await expectFailure(
      await post(requisitionStatus(PR.rvSouthPaper), { status: "cancelled" }, USER.rvTom),
      404,
    );
    const own = await createDraft(USER.rvHelen);
    const submissionKey = crypto.randomUUID();
    const submitOwn = () =>
      post(requisitionStatus(own.id), { status: "submitted" }, USER.rvHelen, submissionKey);
    expect((await submitOwn()).status).toBe(200);
    await expectFailure(await post(requisitionDecision(own.id), { decision: "approved" }), 409);
    const profile = mockDb.roleProfiles.find((row) => row.id === own.requestedByStaffProfileId);
    if (!profile) throw new Error("Missing staff profile");
    mockDb.roleProfiles.unshift({ ...profile, id: "replacement-staff-profile" });
    await expectFailure(await submitOwn(), 403);
    await expectFailure(await post(requisitionDecision(own.id), { decision: "approved" }), 409);
    const otherDraft = await createDraft();
    await expectFailure(await post(requisitionStatus(otherDraft.id), { status: "submitted" }), 403);
    const key = crypto.randomUUID();
    const cancelPath = requisitionStatus(otherDraft.id);
    const cancellation = { status: "cancelled" };
    const cancelled = await post(cancelPath, cancellation, USER.rvHelen, key);
    expect(cancelled.status).toBe(200);
    const cancelledDraft = PurchaseRequisitionSchema.parse(await cancelled.json());
    expect(cancelledDraft).toMatchObject({
      status: "cancelled",
      submittedAt: cancelledDraft.updatedAt,
    });
    const roleIds = mockDb.roleAssignments
      .filter((row) => row.userId === USER.rvHelen)
      .map((row) => row.roleId);
    for (const role of mockDb.roles.filter((row) => roleIds.includes(row.id)))
      role.permissions = role.permissions.filter((code) => code !== "m58.procurement.manage");
    await expectFailure(await post(cancelPath, cancellation, USER.rvHelen, key), 404);
  });
  it("validates quote scope, approval, vendor, expiry, and complete lines before pricing", async () => {
    const row = await createDraft();
    const quote = {
      requisitionId: row.id,
      vendorId: VENDOR.rvPaper,
      quoteRef: "Q-3",
      validUntil: tenantDate(TENANT.riverside),
      lines: [
        { lineNo: 1, unitPrice: 11, leadTimeDays: 0 },
        { lineNo: 2, unitPrice: 17, leadTimeDays: null },
      ],
    };
    const failedQuoteKey = crypto.randomUUID();
    await expectFailure(await post("/vendor-quotes", quote, USER.rvHelen, failedQuoteKey), 409);
    expect(
      (await post(requisitionStatus(row.id), { status: "submitted" }, USER.rvTom)).status,
    ).toBe(200);
    expect((await post(requisitionDecision(row.id), { decision: "approved" })).status).toBe(200);
    await expectFailure(await post("/vendor-quotes", quote, USER.rvHelen, failedQuoteKey), 409);
    await expectFailure(
      await post("/vendor-quotes", { ...quote, lines: quote.lines.slice(0, 1) }),
      422,
      "lines",
    );
    await expectFailure(
      await post("/vendor-quotes", { ...quote, vendorId: VENDOR.rvBlocked }),
      409,
    );
    await expectFailure(
      await post("/vendor-quotes", { ...quote, vendorId: VENDOR.lsCraft }),
      422,
      "vendorId",
    );
    await expectFailure(
      await post("/vendor-quotes", { ...quote, requisitionId: PR.lsArtSupplies }),
      422,
      "requisitionId",
    );
    await expectFailure(
      await post("/vendor-quotes", { ...quote, validUntil: "2000-01-01" }),
      422,
      "validUntil",
    );
    const response = await post("/vendor-quotes", quote);
    expect(response.status).toBe(201);
    expect(VendorQuoteSchema.parse(await response.json())).toMatchObject({
      totalAmount: 78,
      currency: "GBP",
      fileId: null,
      lines: quote.lines,
    });
  });
  it("records one human comparison decision without creating an order", async () => {
    const comparison = mockDb.procurementQuoteComparisons.find(
      (row) => row.id === QUOTE_COMPARISON.rvSouthPaper,
    );
    if (!comparison) throw new Error("Missing Riverside comparison fixture");
    const path = comparisonDecision(comparison.id);
    const before = mockDb.purchaseOrders.length;
    await expectFailure(await post(path, { decision: "overridden" }), 422, "chosenQuoteId");
    await expectFailure(
      await post(path, { decision: "overridden", chosenQuoteId: comparison.recommendedQuoteId }),
      422,
      "chosenQuoteId",
    );
    const chosenQuoteId = comparison.rankedQuoteIds.find(
      (id) => id !== comparison.recommendedQuoteId,
    );
    const response = await post(path, { decision: "overridden", chosenQuoteId });
    expect(response.status).toBe(200);
    expect(ProcurementQuoteComparisonSchema.parse(await response.json())).toMatchObject({
      decision: "overridden",
      chosenQuoteId,
      decidedByStaffProfileId: expect.any(String),
    });
    await expectFailure(await post(path, { decision: "accepted" }), 409);
    expect(mockDb.purchaseOrders).toHaveLength(before);
  });

  it("denies guardians and learners on every route and checks entitlement and tenant references", async () => {
    for (const user of [USER.rvGrace, USER.rvOliver]) {
      for (const path of [
        requisitions,
        requisitionStatus(PR.rvSouthPaper),
        requisitionDecision(PR.rvSouthPaper),
        "/vendor-quotes",
        comparisonDecision(QUOTE_COMPARISON.rvSouthPaper),
      ])
        await expectFailure(await post(path, {}, user), 403);
    }
    for (const path of [
      requisitionStatus(PR.lsExtraBrush),
      requisitionDecision(PR.lsExtraBrush),
      comparisonDecision(QUOTE_COMPARISON.lsArtSupplies),
    ])
      await expectFailure(await post(path, {}), 404);
    await expectFailure(
      await post(requisitions, {
        ...draft,
        lines: [{ ...draft.lines[0], stockItemId: STOCK_ITEM.lsPaint }],
      }),
      422,
      "lines.0.stockItemId",
    );
    const index = mockDb.entitlements.findIndex(
      (row) => row.tenantId === TENANT.riverside && row.moduleId === "M58",
    );
    expect(index).toBeGreaterThanOrEqual(0);
    mockDb.entitlements.splice(index, 1);
    await expectFailure(await post(requisitions, draft), 403);
  });

  it("replays concurrent requests by user, tenant, and path", async () => {
    const key = crypto.randomUUID();
    const before = mockDb.purchaseRequisitions.length;
    const [first, replay] = await Promise.all([
      post(requisitions, draft, USER.rvTom, key),
      post(requisitions, draft, USER.rvTom, key),
    ]);
    expect([first.status, replay.status]).toEqual([201, 201]);
    const row = PurchaseRequisitionSchema.parse(await first.json());
    expect(await replay.json()).toEqual(row);
    expect(mockDb.purchaseRequisitions).toHaveLength(before + 1);
    const second = await post(requisitions, draft, USER.rvAmira, key);
    expect(second.status).toBe(201);
    expect((await second.json()).id).not.toBe(row.id);
    const path = requisitionStatus(row.id);
    const submitted = await post(path, { status: "submitted" }, USER.rvTom, key);
    const cancelled = await post(path, { status: "cancelled" }, USER.rvTom);
    const submittedAt = PurchaseRequisitionSchema.parse(await submitted.json()).submittedAt;
    expect(PurchaseRequisitionSchema.parse(await cancelled.json())).toMatchObject({
      status: "cancelled",
      submittedAt,
    });
    const otherUser = mockDb.users.find((user) => user.id === USER.lsArjun);
    if (!otherUser) throw new Error("Missing Little Steps teacher");
    otherUser.id = USER.rvTom;
    const other = await post(
      requisitions,
      {
        ...draft,
        currency: "INR",
        lines: [{ ...draft.lines[0], stockItemId: STOCK_ITEM.lsPaint }],
      },
      USER.rvTom,
      key,
      TENANT.littleSteps,
    );
    expect(PurchaseRequisitionSchema.parse(await other.json()).number).toBe("PR-LS-003");
    await expectFailure(await post(requisitions, draft, USER.rvTom, ""), 400);
  });
});
