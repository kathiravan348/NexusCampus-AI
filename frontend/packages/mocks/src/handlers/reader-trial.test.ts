import { afterAll, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
it("requires a current holder and rejects unknown devices", async () => {
  const get = (user: string) =>
    fetch("http://localhost/api/v1/reader-trial?first=2026-05-01&deviceId=unknown", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get(USER.rvGrace)).status).toBe(403);
  expect((await get(USER.rvHelen)).status).toBe(404);
});
