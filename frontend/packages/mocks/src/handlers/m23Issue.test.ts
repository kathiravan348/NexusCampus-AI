import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

async function post(path: string, body: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.littleSteps,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

function bonafide(learnerId: string) {
  const place = mockDb.enrolments.find((row) => row.learnerId === learnerId)!;
  return {
    learnerId,
    kind: "bonafide",
    academicYearId: place.academicYearId,
    purpose: "Bank account",
    conduct: null as string | null,
    reason: null as string | null,
  };
}
const print = (documentId: string, user?: string) =>
  post("/issued-document-prints", { documentId }, user);

describe("M23 certificates and ID cards", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("keeps the facts of the issue day and refuses what is not true", async () => {
    const input = bonafide(LEARNER.lsKavya);
    const made = await post("/issued-documents", input);
    expect(made.status).toBe(201);
    expect(mockDb.issuedDocuments[0]!.id).toBe(made.data.id);
    const paper = (await print(made.data.id)).data;
    const learner = mockDb.learners.find((row) => row.id === LEARNER.lsKavya)!;
    const person = mockDb.people.find((row) => row.id === learner.personId)!;
    expect(paper.content.learnerName).toBe(person.legalName);
    expect(paper.content.dateOfBirth).toBeNull();
    person.legalName = "Someone Else";
    expect((await print(made.data.id)).data).toEqual(paper);

    const transfer = { ...input, kind: "transfer", conduct: "Kind", reason: "Moves" };
    expect((await post("/issued-documents", transfer)).path).toBe("learnerId");
    expect((await post("/issued-documents", { ...transfer, reason: null })).path).toBe("reason");
    Object.assign(learner, { status: "withdrawn", leftOn: "2026-11-30" });
    expect((await post("/issued-documents", input)).path).toBe("learnerId");
    const second = await post("/issued-documents", transfer);
    expect(second.data.number.slice(-1)).toBe("2");
    expect((await post("/issued-documents", transfer)).path).toBe("kind");
    await post(`/issued-documents/${second.data.id}/revoke`, { reason: "Mistake" });
    expect((await print(second.data.id)).path).toBe("documentId");
  });

  it("adds what was paid in the year, less refunds", async () => {
    const input = { ...bonafide(LEARNER.lsKavya), kind: "fee" };
    mockDb.feeRefunds = [];
    const year = mockDb.calendars.find((row) => row.id === input.academicYearId)!;
    const invoice = mockDb.feeInvoices.find((row) => row.tenantId === TENANT.littleSteps)!;
    Object.assign(invoice, { learnerId: input.learnerId, issuedOn: year.startsOn, paid: 900 });
    mockDb.feeInvoices = [invoice];
    const payment = mockDb.feePayments[0]!;
    Object.assign(payment, { invoiceIds: [invoice.id], currency: invoice.currency });
    mockDb.feePayments = [payment];
    const { data } = await post("/issued-documents", input);
    const paid = (await print(data.id)).data.content.paid;
    expect(paid).toEqual([{ currency: invoice.currency, amount: 900 }]);
    invoice.paid = 0;
    expect((await post("/issued-documents", input)).path).toBe("academicYearId");
  });

  it("prints cards of a class and lets a family print its own certificate only", async () => {
    const { classGroupId } = mockDb.enrolments.find((row) => row.learnerId === LEARNER.lsKavya)!;
    const byClass = { kind: "learner", ids: null, classGroupId };
    const { cards } = (await post("/id-card-prints", byClass)).data;
    expect(cards.map((card: { id: string }) => card.id)).toContain(LEARNER.lsKavya);
    expect(Object.keys(cards[0])).not.toContain("dateOfBirth");
    expect((await post("/id-card-prints", { ...byClass, kind: "staff" })).path).toBe("ids");
    expect((await post("/id-card-prints", byClass, USER.lsSunita)).status).toBe(403);

    const own = await post("/issued-documents", bonafide(LEARNER.lsRohan));
    const other = await post("/issued-documents", bonafide(LEARNER.lsKavya));
    expect((await print(own.data.id, USER.lsSunita)).status).toBe(200);
    expect((await print(other.data.id, USER.lsSunita)).status).toBe(404);
  });
});
