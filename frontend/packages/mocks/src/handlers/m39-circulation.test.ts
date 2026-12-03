import { HoldSchema, LoanSchema, type Loan } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CATALOGUE_RECORD,
  LEARNER,
  LIBRARY_COPY,
  LIBRARY_HOLD,
  LIBRARY_LOAN,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown = undefined, options: SendOptions = {}) {
  const { user = USER.rvHelen, tenant = rv, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

function profileOf(learnerId: string): string {
  return mockDb.learners.find((row) => row.id === learnerId)!.roleProfileId;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function issueBody(copyId: string, borrowerProfileId: string, dueOn = addDays(tenantDate(rv), 14)) {
  return {
    clientId: globalThis.crypto.randomUUID(),
    deviceId: null,
    copyId,
    borrowerProfileId,
    dueOn,
  };
}

function loan(id: string) {
  return mockDb.libraryLoans.find((row) => row.id === id)!;
}
function hold(id: string) {
  return mockDb.libraryHolds.find((row) => row.id === id)!;
}
function copy(id: string) {
  return mockDb.libraryCopies.find((row) => row.id === id)!;
}

function activeLoan(id: string, base: Loan, patch: Partial<Loan>): Loan {
  const row: Loan = { ...base, id, status: "active", returnedAt: null, renewals: 0, ...patch };
  mockDb.libraryLoans.push(row);
  return row;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M39 circulation writes — librarian", () => {
  it("issues offline with clientId replay, returns to the next hold and issues it", async () => {
    const mia = profileOf(LEARNER.rvMia);
    const body = issueBody(LIBRARY_COPY.rvAvailable, mia);
    const loansBefore = mockDb.libraryLoans.length;

    const created = await send("/loans", body);
    expect(created.status).toBe(201);
    const issued = LoanSchema.parse(await created.json());
    expect(issued).toMatchObject({ status: "active", renewals: 0, borrowerKind: "learner" });
    expect(copy(LIBRARY_COPY.rvAvailable).status).toBe("on_loan");

    const replay = await send("/loans", body);
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as Loan).id).toBe(issued.id);
    expect(mockDb.libraryLoans).toHaveLength(loansBefore + 1);

    const key = "return-leo";
    const returned = await send(`/loans/${LIBRARY_LOAN.rvActive}/return`, undefined, { key });
    expect(returned.status).toBe(200);
    expect(loan(LIBRARY_LOAN.rvActive)).toMatchObject({ status: "returned" });
    expect(hold(LIBRARY_HOLD.rvWaiting)).toMatchObject({ status: "ready", position: 2 });
    expect(copy(LIBRARY_COPY.rvLoaned).status).toBe("on_hold");

    const again = await send(`/loans/${LIBRARY_LOAN.rvActive}/return`, undefined, { key });
    expect(again.status).toBe(200);
    expect(mockDb.libraryHolds.filter((row) => row.status === "ready")).toHaveLength(2);

    const fromHold = await send("/loans", issueBody(LIBRARY_COPY.rvLoaned, mia));
    expect(fromHold.status).toBe(201);
    expect(hold(LIBRARY_HOLD.rvWaiting)).toMatchObject({ status: "fulfilled", readyUntil: null });
    expect(hold(LIBRARY_HOLD.rvReady).position).toBe(1);
  });

  it("renews by the original length, at most three times and never over a waiting hold", async () => {
    const waiting = await send(`/loans/${LIBRARY_LOAN.rvActive}/renew`);
    expect(waiting.status).toBe(409);

    hold(LIBRARY_HOLD.rvWaiting).status = "cancelled";
    const key = "renew-once";
    const renewed = await send(`/loans/${LIBRARY_LOAN.rvActive}/renew`, undefined, { key });
    expect(renewed.status).toBe(200);
    expect(loan(LIBRARY_LOAN.rvActive)).toMatchObject({ renewals: 1, dueOn: "2026-12-22" });
    expect((await send(`/loans/${LIBRARY_LOAN.rvActive}/renew`, undefined, { key })).status).toBe(
      200,
    );
    expect(loan(LIBRARY_LOAN.rvActive).renewals).toBe(1);

    loan(LIBRARY_LOAN.rvActive).renewals = 3;
    expect((await send(`/loans/${LIBRARY_LOAN.rvActive}/renew`)).status).toBe(409);
  });

  it("denies in order and never echoes input", async () => {
    const mia = profileOf(LEARNER.rvMia);
    const onLoan = await send("/loans", issueBody(LIBRARY_COPY.rvLoaned, mia));
    expect(onLoan.status).toBe(409);
    expect((await send("/loans", issueBody(LIBRARY_COPY.nbOverdue, mia))).status).toBe(404);
    expect(
      (await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia), { key: null })).status,
    ).toBe(400);
    expect(
      (await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia), { user: USER.rvTom })).status,
    ).toBe(403);

    const secret = "Mia Private Note 42";
    const invalid = await send("/loans", {
      ...issueBody(LIBRARY_COPY.rvAvailable, mia),
      borrowerProfileId: secret,
    });
    expect(invalid.status).toBe(422);
    const text = await invalid.text();
    expect(text).not.toContain(secret);
    expect(text).toContain("Invalid library field");

    const onShelf = await send("/holds", {
      recordId: CATALOGUE_RECORD.rvPonds,
      borrowerProfileId: mia,
    });
    expect(onShelf.status).toBe(409);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M39"),
    );
    const off = await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia), {
      user: USER.rvTom,
    });
    expect(off.status).toBe(403);
    expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
  });

  it("checks dueOn against the institution's date, not the UTC date (D103)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-20T23:30:00Z"));
    expect(tenantDate(rv)).toBe("2026-09-21");
    const mia = profileOf(LEARNER.rvMia);
    const yesterday = await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia, "2026-09-20"));
    expect(yesterday.status).toBe(422);
    expect(await yesterday.json()).toMatchObject({ error: { details: [{ path: "dueOn" }] } });
    const late = await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia, "2027-01-20"));
    expect(late.status).toBe(422);
    const today = await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, mia, "2026-09-21"));
    expect(today.status).toBe(201);
  });
});

describe("M39 circulation writes — borrowers", () => {
  it("lets a learner renew their own loan and place and cancel a hold", async () => {
    const jordan = profileOf(LEARNER.nbJordan);
    const as = { user: USER.nbJordan, tenant: nb };
    const base = loan(LIBRARY_LOAN.nbReturned);
    copy(LIBRARY_COPY.nbWithdrawn).status = "on_loan";
    activeLoan("lln-nb-jordan-active", base, {
      issuedAt: "2026-11-20T10:00:00Z",
      dueOn: "2026-12-04",
    });

    const renewed = await send("/loans/lln-nb-jordan-active/renew", undefined, as);
    expect(renewed.status).toBe(200);
    expect(loan("lln-nb-jordan-active")).toMatchObject({ renewals: 1, dueOn: "2026-12-18" });

    const placed = await send(
      "/holds",
      { recordId: CATALOGUE_RECORD.nbAlgorithms, borrowerProfileId: jordan },
      as,
    );
    expect(placed.status).toBe(201);
    const held = HoldSchema.parse(await placed.json());
    expect(held).toMatchObject({ status: "waiting", position: 1 });
    const twice = await send(
      "/holds",
      { recordId: CATALOGUE_RECORD.nbAlgorithms, borrowerProfileId: jordan },
      as,
    );
    expect(twice.status).toBe(409);

    const key = "cancel-jordan";
    expect((await send(`/holds/${held.id}/cancel`, undefined, { ...as, key })).status).toBe(200);
    expect(hold(held.id).status).toBe("cancelled");
    expect((await send(`/holds/${held.id}/cancel`, undefined, { ...as, key })).status).toBe(200);
    expect((await send(`/holds/${held.id}/cancel`, undefined, as)).status).toBe(409);
  });

  it("keeps learners to their own profile and guardians out of a child's circulation (G-6)", async () => {
    const as = { user: USER.nbJordan, tenant: nb };
    expect((await send(`/loans/${LIBRARY_LOAN.nbOverdue}/renew`, undefined, as)).status).toBe(404);
    const aiden = profileOf(LEARNER.nbAiden);
    const forAiden = await send(
      "/holds",
      { recordId: CATALOGUE_RECORD.nbAlgorithms, borrowerProfileId: aiden },
      as,
    );
    expect(forAiden.status).toBe(404);
    const issue = await send(
      "/loans",
      issueBody(LIBRARY_COPY.nbOverdue, profileOf(LEARNER.nbJordan)),
      as,
    );
    expect(issue.status).toBe(403);

    const mia = profileOf(LEARNER.rvMia);
    activeLoan("lln-rv-mia-active", loan(LIBRARY_LOAN.rvActive), { borrowerProfileId: mia });
    const guardian = { user: USER.rvGrace };
    expect((await send("/loans/lln-rv-mia-active/renew", undefined, guardian)).status).toBe(404);
    expect(
      (await send(`/holds/${LIBRARY_HOLD.rvWaiting}/cancel`, undefined, guardian)).status,
    ).toBe(404);
    expect(loan("lln-rv-mia-active").renewals).toBe(0);
  });

  it("fulfils a ready hold when its borrower takes a shelf copy instead", async () => {
    const staffBorrower = hold(LIBRARY_HOLD.rvReady).borrowerProfileId;
    const issued = await send("/loans", issueBody(LIBRARY_COPY.rvAvailable, staffBorrower));
    expect(issued.status).toBe(201);
    expect(hold(LIBRARY_HOLD.rvReady)).toMatchObject({ status: "fulfilled", readyUntil: null });
    expect(hold(LIBRARY_HOLD.rvWaiting)).toMatchObject({ status: "ready", position: 1 });
    expect(copy(LIBRARY_COPY.rvHeld).status).toBe("on_hold");
  });

  it("passes a cancelled ready hold's copy to the next in line", async () => {
    const key = "cancel-ready";
    const cancelled = await send(`/holds/${LIBRARY_HOLD.rvReady}/cancel`, undefined, { key });
    expect(cancelled.status).toBe(200);
    expect(hold(LIBRARY_HOLD.rvWaiting)).toMatchObject({ status: "ready", position: 1 });
    expect(copy(LIBRARY_COPY.rvHeld).status).toBe("on_hold");

    const cancelledNext = await send(`/holds/${LIBRARY_HOLD.rvWaiting}/cancel`);
    expect(cancelledNext.status).toBe(200);
    expect(copy(LIBRARY_COPY.rvHeld).status).toBe("available");
  });
});
