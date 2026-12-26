import { DeviceReportSchema } from "@nexus/contracts";
import { beforeAll, afterEach, afterAll, it, expect } from "vitest";
import { server } from "../node";
import { resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { MOCK_HEADER } from "../context";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => resetMockDb());
afterAll(() => server.close());
it("rejects raw events and reports duplicate samples", async () => {
  const send = (body: unknown) =>
    fetch("http://localhost/api/v1/iot-simulations", {
      method: "POST",
      headers: {
        [MOCK_HEADER.tenant]: TENANT.riverside,
        [MOCK_HEADER.user]: USER.rvHelen,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
    });
  const body = { adapter: "tracker", scenario: "duplicate" };
  expect((await send({ ...body, positions: [] })).status).toBe(422);
  expect(DeviceReportSchema.parse(await (await send(body)).json()).duplicates).toBe(1);
});
