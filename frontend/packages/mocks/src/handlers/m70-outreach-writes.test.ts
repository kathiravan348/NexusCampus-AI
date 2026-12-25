import { AppealDraftSchema, DonationSchema, JournalEntrySchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { ALUMNUS, APPEAL_DRAFT, DONATION, DONOR_SEGMENT } from "../fixtures/ids-stage6-alumni";
import { LEDGER_ACCOUNT } from "../fixtures/ids-stage3";
import { server } from "../node";

const nb = TENANT.northbridge;
const [cash, income, expense] = LEDGER_ACCOUNT.nb;
const accounts = { incomeAccountId: income, paidFromAccountId: cash };
const send = `/appeal-drafts/${APPEAL_DRAFT.nb.library}/send`;

function write(
  path: string,
  body: unknown,
  key: string = crypto.randomUUID(),
  tenantId: string = nb,
) {
  const user = mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, "admin"),
  )!;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user.userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
const status = async (path: string, body: unknown) => (await write(path, body)).status;
const approve = () =>
  status(`/appeal-drafts/${APPEAL_DRAFT.nb.library}/decide`, { decision: "accepted" });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M70 sending an appeal", () => {
  it("sends an approved draft once, to consenting alumni with a person record", async () => {
    expect(await status(send, { segmentId: null })).toBe(409);
    await approve();
    expect(await status(send, {})).toBe(422);
    const key = crypto.randomUUID();
    const response = await write(send, { segmentId: null }, key);
    const { sending } = AppealDraftSchema.parse(await response.json());
    expect(sending).toMatchObject({ recipients: 1, notReachable: 1, delivered: 1, failed: 0 });
    expect((await write(send, { segmentId: null }, key)).status).toBe(200);
    expect(await status(send, { segmentId: null })).toBe(409);
    expect(JSON.stringify(mockDb.auditEvents.at(-1))).not.toMatch(/example|jordan/i);
  });

  it("refuses when consent was withdrawn, the segment is not accepted or the campaign is not live", async () => {
    await approve();
    expect(await status(send, { segmentId: DONOR_SEGMENT.nb.graduates })).toBe(409);
    expect(await status(send, { segmentId: "unknown" })).toBe(404);
    expect(
      await status(`/appeal-drafts/${APPEAL_DRAFT.nb.general}/send`, { segmentId: null }),
    ).toBe(409);
    await write(`/alumni/${ALUMNUS.nb.jordan}/consent`, { consentToContact: false });
    expect(await status(send, { segmentId: DONOR_SEGMENT.nb.returning })).toBe(409);
    expect((await write(send, { segmentId: null }, undefined, TENANT.riverside)).status).toBe(404);
  });
});

describe("M70 ledger entry of a refund", () => {
  const path = `/donations/${DONATION.nb.cheque}/refund-entry`;

  it("posts one balanced entry that names no donor", async () => {
    const saved = DonationSchema.parse(await (await write(path, accounts)).json());
    const entry = JournalEntrySchema.parse(
      mockDb.journalEntries.find((row) => row.id === saved.refundEntryId),
    );
    expect(entry).toMatchObject({
      reference: "REFUND-AL-RC-NB-003",
      postedOn: "2026-12-10",
      lines: [
        { accountId: income, debit: 10000, credit: 0 },
        { accountId: cash, debit: 0, credit: 10000 },
      ],
    });
    expect(await status(path, accounts)).toBe(409);
  });

  it("books the refund of a closed year today, and refuses it without an open year", async () => {
    const { institutionId } = mockDb.ledgerAccounts.find((row) => row.id === cash)!;
    const base = {
      tenantId: TENANT.northbridge,
      institutionId,
      openingCurrencies: [],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-12-16T00:00:00Z",
    };
    const closed = {
      ...base,
      id: "fyr-old",
      name: "Old",
      startsOn: "2026-01-01",
      endsOn: "2026-12-15",
      status: "closed" as const,
      closedAt: "2026-12-16T00:00:00Z",
    };
    mockDb.financialYears = [closed];
    expect(await status(path, accounts)).toBe(409);
    const next = { startsOn: "2026-12-16", endsOn: "2099-12-31", closedAt: null };
    mockDb.financialYears = [
      closed,
      { ...base, ...next, id: "fyr-new", name: "New", status: "open" as const },
    ];
    const saved = DonationSchema.parse(await (await write(path, accounts)).json());
    const entry = mockDb.journalEntries.find((row) => row.id === saved.refundEntryId)!;
    expect(entry.postedOn >= "2026-12-16").toBe(true);
  });

  it("refuses a gift that is not refunded, a wrong account and staff without the accounting right", async () => {
    expect(await status(`/donations/${DONATION.nb.transfer}/refund-entry`, accounts)).toBe(409);
    expect(await status(path, { ...accounts, incomeAccountId: expense })).toBe(422);
    expect(await status(path, { ...accounts, paidFromAccountId: income })).toBe(422);
    for (const role of mockDb.roles)
      role.permissions = role.permissions.filter((code) => code !== "m19.accounts.manage");
    expect(await status(path, accounts)).toBe(403);
  });
});
