import { ReaderCandidateSchema, pageSchema } from "@nexus/contracts";
import { afterAll, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
it("requires device management and supervisor permissions for candidate lookup", async () => {
  const get = (user: string) =>
    fetch("http://localhost/api/v1/attendance-reader-people", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get(USER.rvGrace)).status).toBe(403);
  expect(
    pageSchema(ReaderCandidateSchema).parse(await (await get(USER.rvHelen)).json()).items.length,
  ).toBeGreaterThan(0);
});
