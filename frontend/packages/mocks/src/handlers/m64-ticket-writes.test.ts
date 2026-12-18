import { EventRegistrationSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
function write(path: string, body: unknown, user: string = USER.rvGrace, method = "POST") {
  return fetch("http://localhost/api/v1" + path, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
}
function setup(paid = false) {
  const event = mockDb.campusEvents.find((row) => row.tenantId === tenant)!;
  Object.assign(event, {
    status: "published",
    capacity: 1,
    audiences: ["learners", "guardians"],
    ticketPrice: paid ? 100 : null,
    currency: paid ? "GBP" : null,
  });
  mockDb.eventRegistrations.splice(0, mockDb.eventRegistrations.length);
  const learner = mockDb.learners.find((row) => row.id === LEARNER.rvOliver)!;
  const profile = mockDb.roleProfiles.find(
    (row) => row.personId === learner.personId && row.kind === "learner",
  )!;
  const wallet = mockDb.wallets.find((row) => row.holderRefId === profile.id)!;
  if (paid) {
    event.currency = wallet.currency;
    wallet.balance = 1000;
    wallet.status = "active";
  }
  return {
    event,
    wallet,
    data: {
      eventId: event.id,
      attendeeKind: "learner",
      attendeeRefId: profile.id,
      guestName: null,
      ticketCount: 1,
      payment: paid ? "wallet" : "free",
      providerReference: null,
    },
  };
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M64 ticket writes", () => {
  it("registers own learner, waitlists and promotes, and checks in once", async () => {
    const { event, data } = setup();
    const response = await write("/event-registrations", data);
    expect(response.status).toBe(201);
    const row = EventRegistrationSchema.parse(await response.json());
    const other = mockDb.learners.find((r) => r.id === LEARNER.rvLeo)!;
    const profile = mockDb.roleProfiles.find(
      (r) => r.personId === other.personId && r.kind === "learner",
    )!;
    expect(
      (await write("/event-registrations", { ...data, attendeeRefId: profile.id })).status,
    ).toBe(404);
    const guardian = mockDb.users.find((r) => r.id === USER.rvGrace)!;
    const waitingResponse = await write("/event-registrations", {
      ...data,
      attendeeKind: "guardian",
      attendeeRefId: guardian.personId,
    });
    expect(waitingResponse.status).toBe(201);
    const waiting = EventRegistrationSchema.parse(await waitingResponse.json());
    expect(waiting.status).toBe("waitlisted");
    expect((await write("/event-registrations/" + row.id + "/cancel", {})).status).toBe(200);
    expect(mockDb.eventRegistrations.find((r) => r.id === waiting.id)?.status).toBe("registered");
    const check = {
      at: new Date().toISOString(),
      clientId: crypto.randomUUID(),
      deviceId: "door-1",
    };
    const path = "/event-registrations/" + waiting.id + "/check-in";
    const count = mockDb.auditEvents.length;
    expect((await write(path, check, USER.rvTom)).status).toBe(200);
    expect((await write(path, check, USER.rvTom)).status).toBe(200);
    expect(
      (await write(path, { ...check, clientId: crypto.randomUUID() }, USER.rvTom)).status,
    ).toBe(409);
    expect(mockDb.auditEvents.length).toBe(count + 1);
    expect(event.capacity).toBe(1);
  });

  it("prevents reducing capacity below reserved tickets", async () => {
    const { event, data } = setup();
    event.capacity = 2;
    expect((await write("/event-registrations", { ...data, ticketCount: 2 })).status).toBe(201);
    expect(
      (await write("/campus-events/" + event.id, { capacity: 1 }, USER.rvHelen, "PATCH")).status,
    ).toBe(409);
  });

  it("posts a purchase and refund and refuses frozen and short wallets", async () => {
    const { wallet, data } = setup(true);
    const count = mockDb.walletEntries.length;
    wallet.status = "frozen";
    expect((await write("/event-registrations", data)).status).toBe(409);
    wallet.status = "active";
    wallet.balance = 1;
    expect((await write("/event-registrations", data)).status).toBe(409);
    expect(mockDb.walletEntries.length).toBe(count);
    wallet.balance = 1000;
    const response = await write("/event-registrations", data);
    expect(response.status).toBe(201);
    const row = EventRegistrationSchema.parse(await response.json());
    expect(wallet.balance).toBe(900);
    expect((await write("/event-registrations/" + row.id + "/cancel", {})).status).toBe(200);
    expect(wallet.balance).toBe(1000);
    expect(mockDb.walletEntries.slice(count).map((r) => [r.kind, r.sourceModule])).toEqual([
      ["purchase", "M64"],
      ["refund", "M64"],
    ]);
  });

  it("masks online references on writes and reads for guardians", async () => {
    const { data } = setup(true);
    const providerReference = "private-provider-reference";
    const response = await write("/event-registrations", {
      ...data,
      payment: "online",
      providerReference,
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ providerReference: null });
    expect(mockDb.eventRegistrations[0]?.providerReference).toBe(providerReference);
    for (const user of [USER.rvGrace, USER.rvHelen]) {
      const read = await fetch("http://localhost/api/v1/event-registrations", {
        headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
      });
      expect(read.status).toBe(200);
      expect(await read.json()).toMatchObject({
        items: [{ providerReference: user === USER.rvHelen ? providerReference : null }],
      });
    }
    expect(JSON.stringify(mockDb.auditEvents)).not.toContain(providerReference);
  });
});
