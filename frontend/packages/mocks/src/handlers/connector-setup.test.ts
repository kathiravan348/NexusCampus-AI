import { ConnectorStatusSchema } from "@nexus/contracts";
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
import { mockDb } from "../db";
it("restricts connector settings to managers", async () => {
  const row = mockDb.integrationConnections.find(
    (r) => r.tenantId === TENANT.riverside && r.kind === "oneroster",
  )!;
  const get = (user: string) =>
    fetch("http://localhost/api/v1/integration-connections/" + row.id + "/setup", {
      headers: { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user },
    });
  expect((await get(USER.rvGrace)).status).toBe(403);
  expect(
    ConnectorStatusSchema.parse(await (await get(USER.rvHelen)).json()).options[0]?.provider,
  ).toBe("demo-sis");
});
