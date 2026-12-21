import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { CAMPUS_CARD } from "../fixtures/ids-stage6-wallet";
import { server } from "../node";

function send(path: string, user: string, body?: unknown, key = crypto.randomUUID()) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      "Idempotency-Key": key,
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

it("issues and replaces cards with a single active card per holder", async () => {
  const old = mockDb.campusCards.find((row) => row.id === CAMPUS_CARD.rvOliver);
  if (!old) throw new Error("Missing fixture card");
  const replacement = { cardNumberLast4: "0042", form: "virtual", expiresOn: null };
  const issue = { ...replacement, holderKind: old.holderKind, holderRefId: old.holderRefId };
  const path = `/campus-cards/${old.id}`;
  expect((await send("/campus-cards", USER.rvHelen, issue)).status).toBe(409);
  expect((await send(`${path}/replace`, USER.rvHelen, replacement)).status).toBe(409);
  expect((await send(`${path}/report-lost`, USER.rvOliver)).status).toBe(200);
  const key = crypto.randomUUID();
  const issued = await send("/campus-cards", USER.rvHelen, issue, key);
  expect(issued.status).toBe(201);
  const card = await issued.json();
  expect((await send("/campus-cards", USER.rvHelen, issue, key)).status).toBe(200);
  expect((await send(`${path}/replace`, USER.rvHelen, replacement)).status).toBe(409);
  expect((await send(`/campus-cards/${card.id}/block`, USER.rvHelen)).status).toBe(200);
  const lost = mockDb.campusCards.find((row) => row.id === old.id);
  const replaced = await send(`${path}/replace`, USER.rvHelen, replacement);
  expect(replaced.status).toBe(201);
  expect(await replaced.json()).toMatchObject({ ...issue, status: "active" });
  expect(lost?.status).toBe("lost");
  expect(mockDb.campusCards.find((row) => row.id === old.id)).toEqual(lost);
  expect((await send("/campus-cards", USER.rvGrace, issue)).status).toBe(403);
  expect(
    (await send("/campus-cards", USER.rvHelen, { ...issue, cardNumber: "12345678" })).status,
  ).toBe(422);
  expect(
    (await send("/campus-cards", USER.rvHelen, { ...issue, expiresOn: "2000-01-01" })).status,
  ).toBe(422);
  expect(
    (await send("/campus-cards", USER.rvHelen, { ...issue, holderKind: "staff" })).status,
  ).toBe(422);
  expect((await send("/campus-cards/unknown/replace", USER.rvHelen, replacement)).status).toBe(404);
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
