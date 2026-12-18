import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { CAMPUS_CARD } from "../fixtures/ids-stage6-wallet";
import { server } from "../node";

function send(path: string, user: string, body?: unknown) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      "Idempotency-Key": crypto.randomUUID(),
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it.each([USER.rvGrace, USER.rvOliver])(
  "reports the scoped card lost as %s, then blocks it",
  async (user) => {
    const path = `/campus-cards/${CAMPUS_CARD.rvOliver}`;
    expect((await send(`${path}/report-lost`, user)).status).toBe(200);
    expect((await send(`${path}/report-lost`, user)).status).toBe(409);
    expect((await send(`${path}/block`, USER.rvHelen)).status).toBe(200);
  },
);

it("deduplicates access taps by tenant and client, rejecting a different device", async () => {
  const count = mockDb.accessTaps.length;
  const body = {
    cardId: CAMPUS_CARD.rvOliver,
    readerId: "reader-1",
    at: new Date().toISOString(),
    result: "granted",
    deniedReason: null,
    clientId: crypto.randomUUID(),
    deviceId: "device-1",
  };
  expect((await send("/access-taps", USER.rvHelen, body)).status).toBe(201);
  expect((await send("/access-taps", USER.rvHelen, body)).status).toBe(200);
  expect((await send("/access-taps", USER.rvHelen, { ...body, deviceId: "device-2" })).status).toBe(
    409,
  );
  expect(mockDb.accessTaps).toHaveLength(count + 1);
});
