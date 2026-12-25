import { FinancialYearClosingSchema, type LedgerAccount } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

async function send(method: string, path: string, body?: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.littleSteps,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}
const ofKind = (kind: LedgerAccount["kind"]) =>
  mockDb.ledgerAccounts.find((row) => row.tenantId === TENANT.littleSteps && row.kind === kind)!;
const institutionId = () => ofKind("asset").institutionId;
const equity = () => ({
  institutionId: institutionId(),
  code: "3010",
  name: "Reserves",
  kind: "equity",
  parentId: null,
  active: true,
});
const year = (startsOn = "2026-04-01", endsOn = "2026-10-31") => ({
  institutionId: institutionId(),
  name: startsOn.slice(0, 7),
  startsOn,
  endsOn,
});
const lines = (cash: string, other: string, amount: number) => [
  { accountId: cash, debit: amount, credit: 0 },
  { accountId: other, debit: 0, credit: amount },
];

describe("M19 accounts and financial years", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("checks code, upper account and type of an account", async () => {
    const made = await send("POST", "/ledger-accounts", equity());
    expect(made.status).toBe(201);
    expect((await send("POST", "/ledger-accounts", equity())).path).toBe("code");
    const below = { ...equity(), code: "3011", parentId: made.data.id };
    const child = await send("POST", "/ledger-accounts", below);
    const path = `/ledger-accounts/${made.data.id}`;
    const circle = await send("PUT", path, { ...equity(), parentId: child.data.id });
    expect([circle.status, circle.path]).toEqual([400, "parentId"]);
    expect((await send("PUT", path, { ...equity(), kind: "asset" })).path).toBe("kind");
    expect((await send("PUT", path, { ...equity(), name: "Funds" })).data.name).toBe("Funds");
    expect((await send("POST", "/ledger-accounts", equity(), USER.lsArjun)).status).toBe(403);
  });

  it("carries a closed year forward and locks it", async () => {
    const cash = ofKind("asset").id;
    const own = (await send("POST", "/ledger-accounts", equity())).data.id as string;
    const first = (await send("POST", "/financial-years", year())).data;
    expect((await send("POST", "/financial-years", year())).path).toBe("startsOn");
    const opening = { currency: "INR", lines: lines(cash, own, 1000) };
    const at = `/financial-years/${first.id}`;
    const wrong = { currency: "INR", lines: lines(cash, ofKind("income").id, 1000) };
    expect((await send("POST", `${at}/opening-balances`, wrong)).path).toBe("lines.1.accountId");
    expect((await send("POST", `${at}/opening-balances`, opening)).status).toBe(201);
    expect((await send("POST", `${at}/opening-balances`, opening)).path).toBe("currency");

    const seen = FinancialYearClosingSchema.parse((await send("GET", `${at}/closing`)).data);
    const [inr] = seen.currencies;
    expect(inr!.debit).toBe(inr!.credit);
    expect(inr!.result).toBe(inr!.income - inr!.expense);
    const body = { entryCount: seen.entryCount, resultAccountId: own };
    expect((await send("POST", `${at}/close`, body)).path).toBe("nextYearId");
    const running = mockDb.financialYears.map((row) => ({ ...row, endsOn: "2099-03-31" }));
    const kept = mockDb.financialYears;
    mockDb.financialYears = running;
    expect((await send("POST", `${at}/close`, body)).path).toBe("ended");
    mockDb.financialYears = kept;
    const next = (await send("POST", "/financial-years", year("2026-11-01", "2027-10-31"))).data;
    expect((await send("POST", `/financial-years/${next.id}/close`, body)).path).toBe(
      "earlierYearOpen",
    );
    expect((await send("POST", `${at}/close`, { ...body, entryCount: 0 })).path).toBe("entryCount");
    const without = await send("POST", `${at}/close`, { ...body, resultAccountId: null });
    expect([without.status, without.path]).toEqual([400, "resultAccountId"]);
    expect((await send("POST", `${at}/close`, body)).data.status).toBe("closed");

    const after = (await send("GET", `/financial-years/${next.id}/closing`)).data;
    expect(after.currencies[0].accounts).toEqual([
      { accountId: cash, balance: inr!.accounts[0]!.balance },
      { accountId: own, balance: -1000 - inr!.result },
    ]);
    const entry = {
      institutionId: institutionId(),
      postedOn: "2026-06-01",
      reference: "LATE",
      currency: "INR",
      lines: lines(cash, own, 5),
    };
    const late = await send("POST", "/journal-entries", entry);
    expect([late.status, late.path]).toEqual([409, "postedOn"]);
    const now = await send("POST", "/journal-entries", { ...entry, postedOn: "2027-06-01" });
    expect(now.status).toBe(201);
  });
});
