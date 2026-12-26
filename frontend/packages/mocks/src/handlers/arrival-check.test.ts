import { ArrivalCheckSchema, pageSchema } from "@nexus/contracts";
import { afterAll, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { TENANT, USER, attendanceSessionId } from "../fixtures";
import { server } from "../node";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
it("keeps arrival checks away from family accounts", async () => {
  const get = (user: string) =>
    fetch(
      "http://localhost/api/v1/attendance-sessions/" +
        attendanceSessionId("ls", 2) +
        "/arrival-check",
      { headers: { [MOCK_HEADER.tenant]: TENANT.littleSteps, [MOCK_HEADER.user]: user } },
    );
  expect((await get(USER.lsSunita)).status).toBe(403);
  expect(
    pageSchema(ArrivalCheckSchema).safeParse(await (await get(USER.lsPriya)).json()).success,
  ).toBe(true);
});
