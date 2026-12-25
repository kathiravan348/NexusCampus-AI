import {
  FamilySavedSchema,
  FamilyPaperSchema,
  GuardianInputSchema,
  HouseholdInputSchema,
  PickupInputSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PERSON, TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
function send(path: string, body: unknown, user: string = USER.rvHelen, method = "POST") {
  return fetch("http://localhost/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
}
const child = PERSON.rvElla;
it("prepares current cards without phone numbers or notes", async () => {
  const body = { learnerPersonId: child, kind: "cards" };
  const response = await send("family-print", body);
  const paper = FamilyPaperSchema.parse(await response.json());
  expect(paper.rows.every((r) => r.phone === null)).toBe(true);
  expect((await send("family-print", { ...body, learnerPersonId: "unknown" })).status).toBe(404);
});
it("hides a child outside the relationship window even with a legacy link", async () => {
  const row = mockDb.guardianRelationships.find(
    (r) => r.learnerPersonId === child && r.guardianPersonId === PERSON.rvDaniel,
  )!;
  mockDb.users = mockDb.users.map((row) =>
    row.id === USER.rvDaniel ? { ...row, status: "active" } : row,
  );
  const read = () =>
    fetch("http://localhost/api/v1/households", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: USER.rvDaniel },
    });
  expect((await read()).status).toBe(200);
  row.effectiveFrom = "2099-01-01";
  expect((await read()).status).toBe(403);
  row.effectiveFrom = "2000-01-01";
  row.effectiveTo = "2001-01-01";
  expect((await read()).status).toBe(403);
});
const phone = "+441234567898";
it("checks tenant and permission before saving household membership", async () => {
  const data = HouseholdInputSchema.parse({
    name: "Test",
    primaryLanguage: null,
    address: null,
    learnerPersonIds: [child],
    guardianPersonIds: [],
  });
  expect((await send("households", data, USER.rvGrace)).status).toBe(403);
  expect(
    (await send("households", { ...data, learnerPersonIds: [child, PERSON.lsKavya] })).status,
  ).toBe(404);
  const response = await send("households", data);
  expect(response.status).toBe(201);
  const { id } = FamilySavedSchema.parse(await response.json());
  expect((await send("households/" + id, data, USER.rvHelen, "PUT")).status).toBe(200);
});
it("keeps restrictions through edits and requires a recorded lift", async () => {
  const fields = {
    kind: "parent",
    parentalResponsibility: true,
    livesWithLearner: false,
    contactPriority: 1,
    pickupRight: "court_restricted",
    courtOrderNote: "Verified",
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
  };
  const data = GuardianInputSchema.parse({
    ...fields,
    learnerPersonId: child,
    guardianPersonId: null,
    newGuardian: { legalName: "Example", phone, email: null },
  });
  const result = await send("guardian-relationships", data);
  expect(result.status).toBe(201);
  const { id } = FamilySavedSchema.parse(await result.json());
  const path = "guardian-relationships/" + id;
  expect(
    (
      await send(
        path,
        { ...fields, pickupRight: "allowed", courtOrderNote: null },
        USER.rvHelen,
        "PUT",
      )
    ).status,
  ).toBe(409);
  const pickup = PickupInputSchema.parse({
    learnerPersonId: child,
    name: "Test",
    phone,
    relationshipLabel: "Family",
    validFrom: "2026-01-01",
    validTo: null,
  });
  expect((await send("authorised-pickups", pickup)).status).toBe(409);
  expect(
    (
      await send(path + "/lift-restriction", {
        proof: "Verified document",
        pickupRight: "not_allowed",
      })
    ).status,
  ).toBe(200);
  expect(mockDb.courtRestrictionEnds).toHaveLength(1);
  expect((await send("authorised-pickups", pickup)).status).toBe(201);
});
