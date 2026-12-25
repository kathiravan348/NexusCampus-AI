import type { SubjectResult } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { rosterFor } from "./m20Roster";

const TEN = TENANT.littleSteps;
async function send(method: string, path: string, body: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TEN,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}
const offering = () =>
  mockDb.subjectOfferings.find((row) => row.tenantId === TEN && rosterFor(row).length >= 2)!;
const paperOf = (name = "Unit 1", more: object = {}) => ({
  subjectOfferingId: offering().id,
  name,
  kind: "test",
  maxMarks: 30,
  weightPercent: 50,
  rubricId: null,
  dueOn: "2026-12-01",
  ...more,
});
const BANDS = [
  { code: "B", label: "Below", minPercent: 0, maxPercent: 50, gradePoint: null },
  { code: "A", label: "Above", minPercent: 50, maxPercent: 100, gradePoint: 9.5 },
];
const institutionId = () => mockDb.institutions.find((row) => row.tenantId === TEN)!.id;
const scheme = (name = "Two grades", bands: unknown = BANDS) => ({
  institutionId: institutionId(),
  name,
  kind: "letter",
  bands,
});
const step = (id: string, status: string, user?: string) =>
  send("POST", `/assessments/${id}/status`, { status }, user);
const mark = (id: string, learnerId: string, marks: number | null) =>
  send("PUT", `/assessments/${id}/marks/${learnerId}`, {
    marks,
    absent: marks === null,
    rubricScores: null,
    remark: null,
  });

describe("M20 gradebook setup", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("keeps grading schemes complete and named once", async () => {
    const made = await send("POST", "/grading-schemes", scheme());
    expect(made.status).toBe(201);
    expect((await send("POST", "/grading-schemes", scheme("TWO grades"))).path).toBe("name");
    const at = `/grading-schemes/${made.data.id}`;
    const gap = [BANDS[0], { ...BANDS[1], minPercent: 60 }];
    expect((await send("PUT", at, scheme("X", gap))).path).toBe("bands");
    const twice = [BANDS[0], { ...BANDS[1], code: "b" }];
    expect((await send("PUT", at, scheme("X", twice))).path).toBe("bands.1.code");
    expect((await send("PUT", at, scheme("Renamed"))).data.name).toBe("Renamed");
    expect((await send("POST", "/grading-schemes", {}, USER.lsArjun)).status).toBe(403);
  });

  it("takes an assessment through its steps", async () => {
    const row = (await send("POST", "/assessments", paperOf())).data;
    expect(row.status).toBe("draft");
    expect((await send("POST", "/assessments", paperOf("UNIT 1"))).path).toBe("name");
    expect((await step(row.id, "published")).path).toBe("status");
    await step(row.id, "open");
    const [first, ...rest] = rosterFor(offering()).map((item) => item.learnerId);
    expect((await mark(row.id, first!, 20)).status).toBe(200);
    expect((await step(row.id, "draft")).path).toBe("marks");
    const at = `/assessments/${row.id}`;
    expect((await send("PUT", at, paperOf("Unit 1", { maxMarks: 19 }))).path).toBe("maxMarks");
    expect((await send("PUT", at, paperOf("Unit 1", { weightPercent: 1 }))).path).toBe(
      "weightPercent",
    );
    await step(row.id, "marking");
    expect((await step(row.id, "moderated")).path).toBe("marks");
    for (const learnerId of rest) await mark(row.id, learnerId, null);
    expect((await step(row.id, "moderated")).status).toBe(200);
    expect((await mark(row.id, first!, 21)).status).toBe(409);
    expect((await send("PUT", at, paperOf())).path).toBe("status");
    expect((await step(row.id, "published")).data.status).toBe("published");
  });

  it("shows zero, absent, unmarked and early work in the effect of weights", async () => {
    mockDb.assessments = mockDb.assessments.filter(
      (row) => row.subjectOfferingId !== offering().id,
    );
    const gradingSchemeId = (await send("POST", "/grading-schemes", scheme())).data.id as string;
    const ids: Record<string, string> = {};
    for (const [name, dueOn] of [
      ["one", "2026-12-01"],
      ["two", null],
      ["early", "1990-01-01"],
      ["draft", null],
    ] as const) {
      ids[name] = (await send("POST", "/assessments", paperOf(name, { dueOn }))).data.id;
      if (name !== "draft") await step(ids[name]!, "open");
    }
    const [a, b] = rosterFor(offering()).map((item) => item.learnerId) as [string, string];
    await mark(ids["one"]!, a, 20);
    await mark(ids["two"]!, a, 0);
    await mark(ids["one"]!, b, null);
    const body = (weights: Record<string, number>) => ({
      gradingSchemeId,
      weights: Object.entries(ids).map(([name, assessmentId]) => ({
        assessmentId,
        weightPercent: weights[name] ?? 50,
      })),
    });
    const at = `/subject-offerings/${offering().id}/weights`;
    const changed = body({ one: 80, two: 20 });
    const seen = (await send("POST", `${at}/preview`, changed)).data;
    const of = (learnerId: string): { before: SubjectResult; after: SubjectResult } =>
      seen.rows.find((row: { learnerId: string }) => row.learnerId === learnerId);
    expect(of(a).before).toEqual({ percent: 33.33, grade: "B", incomplete: false });
    expect(of(a).after).toEqual({ percent: 53.33, grade: "A", incomplete: false });
    expect(of(b).after).toEqual({ percent: 0, grade: "B", incomplete: true });
    expect(seen.changed).toBe(1);
    const some = { ...changed, weights: changed.weights.slice(1) };
    expect((await send("POST", `${at}/preview`, some)).path).toBe("weights");
    expect((await send("POST", at, { ...changed, changed: 0 })).path).toBe("changed");
    expect((await send("POST", at, { ...changed, changed: 1 })).status).toBe(200);
    expect(mockDb.assessments.find((row) => row.id === ids["one"])!.weightPercent).toBe(80);
  });

  it("makes papers of one class only", async () => {
    const { classGroupId } = offering();
    const base = {
      kind: "result",
      output: "print",
      classGroupId,
      assessmentId: null,
      subjectOfferingId: null,
      gradingSchemeId: null,
    };
    const paper = (body: object, user?: string) => send("POST", "/gradebook-papers", body, user);
    const row = (await send("POST", "/assessments", paperOf("Paper test"))).data;
    const blank = await paper({ ...base, kind: "blank", assessmentId: row.id });
    expect(blank.data.assessments).toHaveLength(1);
    expect(blank.data.rows).toHaveLength(rosterFor(offering()).length);
    await step(row.id, "open");
    const [first] = rosterFor(offering());
    await mark(row.id, first!.learnerId, 0);
    const marks = { ...base, kind: "marks", subjectOfferingId: offering().id };
    const sheet = (await paper(marks)).data;
    const at = sheet.assessments.findIndex((item: { id: string }) => item.id === row.id);
    expect(sheet.rows[0].cells[at]).toEqual({ state: "marked", marks: 0 });
    expect(JSON.stringify(sheet)).not.toContain("remark");
    const result = (await paper(base)).data;
    expect(result.rows[0].results).toHaveLength(result.subjects.length);
    expect((await paper({ ...marks, subjectOfferingId: null })).status).toBe(400);
    expect((await paper({ ...base, gradingSchemeId: "none" })).path).toBe("gradingSchemeId");
    expect((await paper({ ...base, classGroupId: "none" })).status).toBe(404);
  });
});
