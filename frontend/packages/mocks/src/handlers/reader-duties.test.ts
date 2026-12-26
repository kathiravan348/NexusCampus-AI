import { ReaderDutySchema, pageSchema } from "@nexus/contracts";
import { afterAll, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
it("shows only dedicated readers to supervisors", async () => {
  const get = (user: string) =>
    fetch("http://localhost/api/v1/reader-duties", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get(USER.rvGrace)).status).toBe(403);
  expect(
    pageSchema(ReaderDutySchema).parse(await (await get(USER.rvHelen)).json()).items.length,
  ).toBe(0);
});
