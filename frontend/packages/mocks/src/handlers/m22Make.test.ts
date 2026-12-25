import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { rosterFor } from "./m20Roster";

const TEN = TENANT.littleSteps;
async function send(method: string, path: string, body?: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TEN,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

/** A class with one closed test of the first term, marked for the first learner only. */
function setting() {
  mockDb.reportCards = [];
  const old = mockDb.assessments.find((row) => row.tenantId === TEN)!;
  const offering = mockDb.subjectOfferings.find((row) => row.id === old.subjectOfferingId)!;
  const group = mockDb.classGroups.find((row) => row.id === offering.classGroupId)!;
  const year = mockDb.calendars.find((row) => row.id === group.academicYearId)!;
  const term = year.periods[0]!;
  const test = { ...old, dueOn: term.endsOn, maxMarks: 20, status: "marking" as const };
  mockDb.assessments = [test];
  const [one, two] = rosterFor(offering).map((row) => row.learnerId);
  const mark = { ...mockDb.markEntries[0]!, assessmentId: test.id, absent: false, marks: 15 };
  mockDb.markEntries = [{ ...mark, learnerId: one! }];
  const scheme = mockDb.gradingSchemes.find((row) => row.institutionId === group.institutionId)!;
  return {
    test,
    one: one!,
    two: two!,
    input: { classGroupId: group.id, periodId: term.id, gradingSchemeId: scheme.id },
  };
}

describe("M22 making report cards", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("waits for closed marks, then makes, moves and replaces a card", async () => {
    const { test, one, two, input } = setting();
    const states = async () =>
      Object.fromEntries(
        (await send("POST", "/report-cards/check", input)).data.rows.map(
          (row: { learnerId: string; state: string }) => [row.learnerId, row.state],
        ),
      );
    expect(await states()).toMatchObject({ [one]: "new", [two]: "waiting" });
    const make = { ...input, learnerIds: [one] };
    expect((await send("POST", "/report-cards/make", make)).path).toBe("openAssessments");
    mockDb.assessments = [{ ...test, status: "published" }];
    const both = { ...make, learnerIds: [one, two] };
    expect((await send("POST", "/report-cards/make", both)).path).toBe("learnerIds");
    expect((await send("POST", "/report-cards/make", make)).data).toEqual({ made: 1 });
    expect(await states()).toMatchObject({ [one]: "same" });

    const card = mockDb.reportCards[0]!;
    expect(card.lines[0]!.marksPercent).toBe(75);
    const { subjectId } = card.lines[0]!;
    const remarks = { lines: [{ subjectId, remark: "Calm and sure" }], overallRemark: "" };
    expect((await send("PUT", `/report-cards/${card.id}/remarks`, remarks)).status).toBe(200);
    const move = (id: string, status: string) =>
      send("POST", "/report-cards/status", { cardIds: [id], status });
    expect((await move(card.id, "published")).path).toBe("status");
    await move(card.id, "approved");
    await move(card.id, "published");

    mockDb.markEntries[0]!.marks = 5;
    expect(await states()).toMatchObject({ [one]: "replace" });
    await send("POST", "/report-cards/make", make);
    const next = mockDb.reportCards[1]!;
    expect(next).toMatchObject({ replacesId: card.id, status: "draft" });
    expect(next.lines[0]).toMatchObject({ marksPercent: 25, remark: "Calm and sure" });
    await move(next.id, "approved");
    await move(next.id, "published");
    expect(mockDb.reportCards.map((row) => row.status)).toEqual(["superseded", "published"]);
  });

  it("prints a card with remarks and a transcript without them", async () => {
    const { one, input } = setting();
    mockDb.assessments = mockDb.assessments.map((row) => ({ ...row, status: "published" }));
    await send("POST", "/report-cards/make", { ...input, learnerIds: [one] });
    const card = mockDb.reportCards[0]!;
    card.overallRemark = "Kind to others";
    const print = { output: "print", cardIds: [card.id], learnerId: null };
    expect((await send("POST", "/report-card-prints", print)).path).toBe("cardIds");
    Object.assign(card, { status: "published", publishedAt: card.updatedAt });
    const [paper] = (await send("POST", "/report-card-prints", print)).data.cards;
    expect(paper).toMatchObject({ overallRemark: "Kind to others", status: "published" });
    const transcript = { output: "xlsx", cardIds: null, learnerId: one };
    const [line] = (await send("POST", "/report-card-prints", transcript)).data.cards;
    expect(line.overallRemark).toBeNull();
    expect((await send("POST", "/report-cards/make", {}, USER.lsSunita)).status).toBe(403);
  });
});
