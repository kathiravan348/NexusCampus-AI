import { StaffGoalSchema, StaffObservationSchema } from "@nexus/contracts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb } from "../db";
import { APPRAISAL_IDS, STAFF_EMPLOYMENT, TENANT, USER, resetMockDb } from "../index";
import { m50WriteHandlers } from "./m50-writes";
import { API_BASE } from "./route";

const server = setupServer(...m50WriteHandlers);
beforeAll(() => server.listen());
afterEach(() => resetMockDb());
afterAll(() => server.close());

const tenant = TENANT.riverside;
const tom = USER.rvTom;
const helen = USER.rvHelen;
const goalInput = {
  staffEmploymentId: STAFF_EMPLOYMENT.rvTom,
  appraisalCycleId: APPRAISAL_IDS[tenant].cycle,
  title: "  Improve classroom feedback  ",
  dueOn: null,
};

function post(path: string, userId: string, body?: unknown, key?: string) {
  return fetch(`http://localhost${API_BASE}${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key ?? globalThis.crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("M50 goals", () => {
  it("creates an own draft once and restricts goal transitions to managers", async () => {
    const before = mockDb.staffGoals.length;
    const responses = await Promise.all([
      post("/staff-goals", tom, goalInput, "create"),
      post("/staff-goals", tom, goalInput, "create"),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const [goal, replay] = await Promise.all(
      responses.map(async (response) => StaffGoalSchema.parse(await response.json())),
    );
    expect(goal).toMatchObject({ status: "draft", title: goalInput.title.trim() });
    expect(replay).toEqual(goal);
    expect(mockDb.staffGoals).toHaveLength(before + 1);

    const other = mockDb.staffEmployments.find(
      (row) => row.tenantId === tenant && row.id !== STAFF_EMPLOYMENT.rvTom,
    )!;
    const forbidden = await post("/staff-goals", tom, {
      ...goalInput,
      staffEmploymentId: other.id,
    });
    expect(forbidden.status).toBe(403);

    const path = `/staff-goals/${goal!.id}/status`;
    expect((await post(path, tom, { status: "agreed" })).status).toBe(403);
    const agreed = await post(path, helen, { status: "agreed" });
    expect(agreed.status).toBe(200);
    expect(StaffGoalSchema.parse(await agreed.json()).status).toBe("agreed");
    const revert = await post(path, helen, { status: "draft" });
    expect(revert.status).toBe(409);
    expect(await revert.json()).toMatchObject({ error: { code: "conflict" } });
    const achieved = await post(path, helen, { status: "achieved" });
    expect(achieved.status).toBe(200);
    expect(StaffGoalSchema.parse(await achieved.json()).status).toBe("achieved");
  });

  it("rejects a foreign employment without disclosing its data", async () => {
    const foreign = mockDb.staffEmployments.find((row) => row.tenantId !== tenant)!;
    const response = await post("/staff-goals", helen, {
      ...goalInput,
      staffEmploymentId: foreign.id,
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
  });

  it("denies guardian and learner users and checks M50 entitlement", async () => {
    for (const kind of ["guardian", "learner"]) {
      const user = mockDb.users.find(
        (candidate) =>
          candidate.tenantId === tenant &&
          mockDb.roleProfiles.some(
            (profile) => profile.personId === candidate.personId && profile.kind === kind,
          ),
      )!;
      expect((await post("/staff-goals", user.id, goalInput)).status).toBe(403);
    }
    const index = mockDb.entitlements.findIndex(
      (row) => row.tenantId === tenant && row.moduleId === "M50",
    );
    mockDb.entitlements[index] = { ...mockDb.entitlements[index]!, enabled: false };
    const response = await post("/staff-goals", helen, goalInput);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

describe("M50 observations", () => {
  it("restricts recording, sharing and acknowledging to their respective actors", async () => {
    const employment = mockDb.staffEmployments.find((row) => row.id === STAFF_EMPLOYMENT.rvTom)!;
    const tomProfileId = employment.staffProfileId;
    const helenPersonId = mockDb.users.find((row) => row.id === helen)!.personId;
    const helenProfileId = mockDb.roleProfiles.find(
      (row) => row.personId === helenPersonId && row.kind === "staff",
    )!.id;
    const input = {
      observedStaffProfileId: tomProfileId,
      classGroupId: null,
      observedAt: "2026-10-12T08:30:00Z",
      focus: "Feedback during practice",
      ratings: [{ criterion: "Feedback", score: 4 }],
      comments: "  Practice included timely feedback.  ",
    };
    expect((await post("/staff-observations", tom, input)).status).toBe(403);
    const self = await post("/staff-observations", helen, {
      ...input,
      observedStaffProfileId: helenProfileId,
    });
    expect(self.status).toBe(422);
    expect(await self.json()).toMatchObject({
      error: { details: [{ path: "observedStaffProfileId", message: "Invalid appraisal field" }] },
    });
    const duplicate = await post("/staff-observations", helen, {
      ...input,
      ratings: [...input.ratings, { criterion: " Feedback ", score: 3 }],
    });
    expect(duplicate.status).toBe(422);
    expect(await duplicate.json()).toMatchObject({
      error: { details: [{ path: "ratings", message: "Invalid appraisal field" }] },
    });

    const created = await post("/staff-observations", helen, input);
    expect(created.status).toBe(201);
    const draft = StaffObservationSchema.parse(await created.json());
    expect(draft).toMatchObject({
      observerStaffProfileId: helenProfileId,
      status: "draft",
      comments: input.comments.trim(),
    });
    const path = `/staff-observations/${draft.id}`;
    expect((await post(`${path}/acknowledge`, tom)).status).toBe(404);
    const shared = StaffObservationSchema.parse(await (await post(`${path}/share`, helen)).json());
    expect(shared.sharedAt).not.toBeNull();
    expect(shared.status).toBe("shared");
    expect((await post(`${path}/share`, tom)).status).toBe(403);
    expect((await post(`${path}/acknowledge`, helen)).status).toBe(403);
    const other = "test_riverside_teacher";
    const tomUser = mockDb.users.find((row) => row.id === tom)!;
    const tomProfile = mockDb.roleProfiles.find((row) => row.id === tomProfileId)!;
    const tomRoles = mockDb.roleAssignments.filter((row) => row.userId === tom);
    mockDb.users.push({ ...tomUser, id: other, personId: other });
    mockDb.roleProfiles.push({ ...tomProfile, id: other, personId: other });
    mockDb.roleAssignments.push(...tomRoles.map((row) => ({ ...row, userId: other })));
    expect((await post(`${path}/acknowledge`, other)).status).toBe(404);
    const response = await post(`${path}/acknowledge`, tom);
    expect(response.status).toBe(200);
    const acknowledged = StaffObservationSchema.parse(await response.json());
    expect(acknowledged.acknowledgedAt).not.toBeNull();
    expect(acknowledged.status).toBe("acknowledged");
  });
});
