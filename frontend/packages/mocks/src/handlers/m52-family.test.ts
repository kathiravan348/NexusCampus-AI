import { BusMessageSchema, pageSchema } from "@nexus/contracts";
import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { server } from "../node";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
it("includes only a responsible guardian's own bus scans", async () => {
  const tenantId = TENANT.riverside;
  async function load(user: string) {
    const res = await fetch("http://localhost/api/v1/bus-messages", {
      headers: { [MOCK_HEADER.user]: user, [MOCK_HEADER.tenant]: tenantId },
    });
    return pageSchema(BusMessageSchema).parse(await res.json()).items;
  }
  expect(await load(USER.rvHelen)).toEqual([]);
  expect(await load(USER.rvGrace)).toHaveLength(1);
  for (const link of mockDb.guardianRelationships) link.parentalResponsibility = false;
  expect(await load(USER.rvGrace)).toEqual([]);
});
