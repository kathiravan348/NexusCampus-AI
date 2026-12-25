import { BusPickupSchema, pageSchema } from "@nexus/contracts";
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
it("hides the staff inbox from family and returns only approved changes to the gate", async () => {
  const get = (desk: string, user: string) =>
    fetch("http://localhost/api/v1/bus-pickups/" + desk, {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get("school", USER.rvGrace)).status).toBe(403);
  expect(
    pageSchema(BusPickupSchema).parse(await (await get("gate", USER.rvHelen)).json()).items,
  ).toEqual([]);
});
