import { ModuleFiguresSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const userWith = (kind: string, right?: string) => {
  const roles = new Set(
    mockDb.roles
      .filter((row) => right === undefined || row.permissions.includes(right))
      .map((row) => row.id),
  );
  const people = new Set(
    mockDb.roleProfiles
      .filter((row) => row.tenantId === TENANT.littleSteps && row.kind === kind)
      .map((row) => row.personId),
  );
  return mockDb.users.find(
    (user) =>
      user.tenantId === TENANT.littleSteps &&
      people.has(user.personId) &&
      (right === undefined ||
        mockDb.roleAssignments.some((row) => row.userId === user.id && roles.has(row.roleId))),
  )!.id;
};

async function show(moduleId: string, user: string) {
  const headers = { [MOCK_HEADER.tenant]: TENANT.littleSteps, [MOCK_HEADER.user]: user };
  const answer = await fetch(`http://localhost/api/v1/module-figures/${moduleId}`, { headers });
  expect(answer.status).toBe(200);
  return ModuleFiguresSchema.parse(await answer.json());
}

const CORE_IDS = ["M12", "M13", "M17", "M18", "M20", "M21"];

describe("Module figures handler", () => {
  it("gives a leader the figures of each core module, and nothing for others", async () => {
    const user = userWith("staff", "m28.dashboards.read");
    for (const moduleId of [
      ...CORE_IDS,
      "M52",
      "M53",
      "M54",
      "M55",
      "M64",
      "M66",
      "M47",
      "M48",
      "M49",
      "M57",
      "M58",
      "M63",
      "M30",
      "M32",
      "M33",
      "M37",
      "M39",
    ]) {
      const { figures } = await show(moduleId, user);
      const on = mockDb.entitlements.some(
        (row) => row.tenantId === TENANT.littleSteps && row.moduleId === moduleId && row.enabled,
      );
      expect(figures.length > 0, moduleId).toBe(on);
      expect(figures.every((row) => row.moduleId === moduleId)).toBe(true);
    }
    expect((await show("M61", user)).figures).toEqual([]);
  });

  it("gives families nothing", async () => {
    expect((await show("M18", userWith("guardian"))).figures).toEqual([]);
  });
});
