import { DailyMenuSchema, MenuItemSchema, PreOrderSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import { server } from "../node";

const tenantId = TENANT.riverside;
function post(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  key: string = crypto.randomUUID(),
) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

const item = {
  name: "Test lunch",
  category: "main",
  price: 100,
  currency: "GBP",
  allergenTags: [],
  dietTags: [],
  active: true,
};
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("canteen writes", () => {
  it("adds and publishes a menu once, and replays the same request", async () => {
    const response = await post("/menu-items", item, USER.rvHelen, "test-key");
    expect(response.status).toBe(201);
    const added = MenuItemSchema.parse(await response.json());
    expect(await (await post("/menu-items", item, USER.rvHelen, "test-key")).json()).toEqual(added);
    expect(mockDb.menuItems.filter((row) => row.id === added.id)).toHaveLength(1);
    const campus = mockDb.campuses.find((row) => row.tenantId === tenantId)!;
    const menuResponse = await post("/daily-menus", {
      campusId: campus.id,
      date: "2099-01-01",
      service: "lunch",
      itemIds: [added.id],
    });
    expect(menuResponse.status).toBe(201);
    const menu = DailyMenuSchema.parse(await menuResponse.json());
    expect((await post("/daily-menus/" + menu.id + "/publish", {})).status).toBe(200);
    expect((await post("/daily-menus/" + menu.id + "/publish", {})).status).toBe(409);
    const order = await post(
      "/pre-orders",
      { learnerId: LEARNER.rvOliver, dailyMenuId: menu.id, itemIds: [added.id] },
      USER.rvGrace,
    );
    expect(order.status).toBe(201);
    expect(PreOrderSchema.parse(await order.json()).status).toBe("placed");
    const another = mockDb.learners.find(
      (row) => row.tenantId === tenantId && row.id !== LEARNER.rvOliver && row.id !== LEARNER.rvMia,
    )!;
    expect(
      (
        await post(
          "/pre-orders",
          { learnerId: another.id, dailyMenuId: menu.id, itemIds: [added.id] },
          USER.rvGrace,
        )
      ).status,
    ).toBe(404);
    const events = mockDb.auditEvents.filter(
      (row) => row.moduleId === "M54" && row.targetId === added.id,
    );
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(item.name);
  });

  it("denies guardian and learner management writes and disabled modules", async () => {
    for (const user of [USER.rvGrace, USER.rvOliver]) {
      expect((await post("/menu-items", item, user)).status).toBe(403);
      expect((await post("/pos-sales", {}, user)).status).toBe(403);
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenantId || row.moduleId !== "M54",
    );
    expect((await post("/menu-items", item)).status).toBe(403);
  });

  it("refuses matching allergies with no health details", async () => {
    const allergy = mockDb.allergies.find(
      (row) =>
        row.tenantId === tenantId &&
        row.learnerId === LEARNER.rvOliver &&
        row.allergenTags.length > 0,
    );
    const tag = allergy?.allergenTags[0] ?? "peanuts";
    if (!allergy) {
      const template = mockDb.allergies[0]!;
      mockDb.allergies.push({
        ...template,
        id: "test-allergy",
        tenantId,
        learnerId: LEARNER.rvOliver,
        allergenTags: [tag],
      });
    }
    const added = MenuItemSchema.parse(
      await (await post("/menu-items", { ...item, allergenTags: [tag] })).json(),
    );
    const campus = mockDb.campuses.find((row) => row.tenantId === tenantId)!;
    const menu = DailyMenuSchema.parse(
      await (
        await post("/daily-menus", {
          campusId: campus.id,
          date: "2099-01-01",
          service: "lunch",
          itemIds: [added.id],
        })
      ).json(),
    );
    await post("/daily-menus/" + menu.id + "/publish", {});
    const response = await post(
      "/pre-orders",
      { learnerId: LEARNER.rvOliver, dailyMenuId: menu.id, itemIds: [added.id] },
      USER.rvGrace,
    );
    expect(response.status).toBe(201);
    const body = await response.text();
    expect(PreOrderSchema.parse(JSON.parse(body)).status).toBe("refused_allergy");
    expect(body).not.toContain(tag);
  });
});
