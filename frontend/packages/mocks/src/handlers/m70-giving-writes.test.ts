import { CampaignSchema, DonationSchema, EndowmentFundSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;
function write(
  path: string,
  body: unknown,
  method = "POST",
  key = crypto.randomUUID(),
  role: "admin" | "teacher" = "admin",
) {
  const user = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: nb,
      [MOCK_HEADER.user]: user.userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const gift = {
  alumnusId: null,
  donorName: "Private Donor Sample",
  campaignId: null,
  fundId: null,
  amount: 123456789,
  currency: "INR",
  method: "cash",
  anonymous: false,
  receiptNumber: null,
  receivedAt: "2025-01-01T00:00:00Z",
};

describe("M70 giving writes", () => {
  it("requires a live campaign and matching currency for offline gifts", async () => {
    const before = mockDb.auditEvents.length;
    const campaign = await write("/campaigns", {
      title: "Campaign",
      fundId: null,
      goal: 1000,
      currency: gift.currency,
      startsOn: "2025-01-01",
      endsOn: "2025-12-31",
    });
    expect(campaign.status).toBe(201);
    const row = CampaignSchema.parse(await campaign.json());
    const body = { ...gift, campaignId: row.id };
    expect((await write("/donations", body)).status).toBe(409);
    expect((await write(`/campaigns/${row.id}/status`, { status: "live" })).status).toBe(200);
    const currency = await write("/donations", { ...body, currency: "USD" });
    expect(currency.status).toBe(422);
    const online = await write("/donations", { ...body, method: "online" });
    expect(online.status).toBe(422);
    const added = await write("/donations", body);
    expect(added.status).toBe(201);
    const donation = DonationSchema.parse(await added.json());
    expect(donation.providerReference).toBeNull();
    const path = `/donations/${donation.id}/refund`;
    expect((await write(path, {})).status).toBe(200);
    expect((await write(path, {})).status).toBe(409);
    const serialized =
      JSON.stringify(mockDb.auditEvents.slice(before)) +
      (await currency.text()) +
      (await online.text());
    expect(serialized).not.toContain(gift.donorName);
    expect(serialized).not.toContain(String(gift.amount));
  });

  it("keeps fund terms immutable and edits only draft campaigns", async () => {
    const added = await write("/endowment-funds", {
      name: "Sample fund",
      purpose: "Scholarships",
      restricted: true,
      corpus: 1000,
      currency: "INR",
    });
    expect(added.status).toBe(201);
    const fund = EndowmentFundSchema.parse(await added.json());
    const fundPath = `/endowment-funds/${fund.id}`;
    expect((await write(fundPath, { purpose: "Library books" }, "PATCH")).status).toBe(200);
    expect((await write(fundPath, { corpus: 2000 }, "PATCH")).status).toBe(422);
    const body = {
      title: "Sample campaign",
      fundId: fund.id,
      goal: 1000,
      currency: "INR",
      startsOn: "2025-01-01",
      endsOn: "2025-12-31",
    };
    expect((await write("/campaigns", { ...body, currency: "USD" })).status).toBe(422);
    const campaign = await write("/campaigns", body);
    expect(campaign.status).toBe(201);
    const row = CampaignSchema.parse(await campaign.json());
    const path = `/campaigns/${row.id}`;
    expect((await write(path, { goal: 2000 }, "PATCH")).status).toBe(200);
    expect((await write(`${path}/status`, { status: "live" })).status).toBe(200);
    expect((await write(path, { goal: 3000 }, "PATCH")).status).toBe(409);
    expect((await write(`${path}/status`, { status: "closed" })).status).toBe(200);
    expect((await write(`${path}/status`, { status: "live" })).status).toBe(409);
  });

  it("requires current consent and a complete human edit", async () => {
    const segment = mockDb.donorSegments.find(
      (s) => s.tenantId === nb && s.decision === "pending",
    )!;
    const member = mockDb.alumni.find((a) => a.id === segment.alumnusIds[0])!;
    const consent = `/alumni/${member.id}/consent`;
    const decide = `/donor-segments/${segment.id}/decide`;
    expect((await write(consent, { consentToContact: false })).status).toBe(200);
    expect((await write(decide, { decision: "accepted" })).status).toBe(409);
    expect((await write(decide, { decision: "dismissed" })).status).toBe(200);
    const draft = mockDb.appealDrafts.find((d) => d.tenantId === nb && d.decision === "pending")!;
    const path = `/appeal-drafts/${draft.id}/decide`;
    expect((await write(path, { decision: "edited", subject: "New subject" })).status).toBe(422);
    expect(
      (await write(path, { decision: "edited", subject: "New subject", body: "New body" })).status,
    ).toBe(200);
    expect(mockDb.appealDrafts.find((d) => d.id === draft.id)).toMatchObject({
      decision: "edited",
      subject: "New subject",
      body: "New body",
    });
    const other = mockDb.campaigns.find((c) => c.tenantId !== nb)!;
    expect((await write("/donations", { ...gift, campaignId: other.id })).status).toBe(404);
    expect((await write("/donations", gift, "POST", crypto.randomUUID(), "teacher")).status).toBe(
      403,
    );
  });
});
