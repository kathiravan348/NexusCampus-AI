import { GatePickupSchema, pageSchema } from "@nexus/contracts";
import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { server } from "../node";
import { resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
it("denies family access and returns validated desk rows", async () => {
  const get = (user: string) =>
    fetch("http://localhost/api/v1/gate-pickups", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get(USER.rvGrace)).status).toBe(403);
  expect(
    pageSchema(GatePickupSchema).parse(await (await get(USER.rvHelen)).json()).items.length,
  ).toBeGreaterThan(0);
});
