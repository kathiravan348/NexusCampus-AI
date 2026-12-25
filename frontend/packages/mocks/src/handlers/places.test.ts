import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const get = (path: string, user: string) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
  });

it("shows a teacher of the north campus no marks or report cards of the south campus", async () => {
  const campusOf = (offeringId: string) => {
    const offering = mockDb.subjectOfferings.find((row) => row.id === offeringId)!;
    return mockDb.classGroups.find((row) => row.id === offering.classGroupId)!.campusId;
  };
  const south = mockDb.assessments.find(
    (row) =>
      row.tenantId === TENANT.riverside &&
      campusOf(row.subjectOfferingId) === CAMPUS.riversideSouth,
  )!;
  const list = async (user: string) =>
    (await (await get("/assessments", user)).json()) as {
      items: { id: string; subjectOfferingId: string }[];
    };
  const tom = await list(USER.rvTom);
  expect(tom.items.length).toBeGreaterThan(0);
  expect(new Set(tom.items.map((row) => campusOf(row.subjectOfferingId)))).toEqual(
    new Set([CAMPUS.riversideNorth]),
  );
  expect((await list(USER.rvHelen)).items.map((row) => row.id)).toContain(south.id);
  for (const path of ["marks", "roster"]) {
    expect((await get(`/assessments/${south.id}/${path}`, USER.rvTom)).status).toBe(404);
    expect((await get(`/assessments/${south.id}/${path}`, USER.rvHelen)).status).toBe(200);
  }
  const card = mockDb.reportCards.find((row) => row.tenantId === TENANT.riverside)!;
  const learner = mockDb.learners.find((row) => row.id === card.learnerId)!;
  expect(learner.campusId).toBe(CAMPUS.riversideSouth);
  expect((await get(`/report-cards?learnerId=${learner.id}`, USER.rvTom)).status).toBe(404);
});
