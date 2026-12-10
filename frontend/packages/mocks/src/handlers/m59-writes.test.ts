import {
  ApiErrorSchema,
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenanceTicketSchema,
  type FacilityBookingInput,
  type MaintenanceTicketInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  FACILITY_BOOKING,
  MAINTENANCE_AI_TRIAGE,
  MAINTENANCE_TICKET,
  PERSON,
  ROOM,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
const teacher = USER.rvTom;
const invalidMessage = "Invalid facilities field";
const bookings = "/facility-bookings";
const tickets = "/maintenance-tickets";
const bookingDecision = (id: string) => `${bookings}/${id}/decision`;
const cancel = (id: string) => `${bookings}/${id}/cancel`;
const status = (id: string) => `${tickets}/${id}/status`;
const triageDecision = (id: string) => `/maintenance-ai-triages/${id}/decision`;
const date = "2030-01-01T00:00:00Z";
const booking: FacilityBookingInput = {
  roomId: ROOM.rvSouth[1],
  purpose: "Private-purpose example",
  startsAt: "2030-01-13T14:00:00Z",
  endsAt: "2030-01-13T15:00:00Z",
  attendees: 2,
};

const description = "Private-description example";
const note = "Private-note example";

function ticket(): MaintenanceTicketInput {
  return {
    clientId: crypto.randomUUID(),
    roomId: ROOM.rvSouth[1],
    assetId: null,
    locationText: null,
    description,
    category: "cleaning",
    priority: "low",
    reportedAt: date,
  };
}

function post(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  key: string = crypto.randomUUID(),
) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

async function failure(request: Promise<Response>, code: number, field?: string) {
  const response = await request;
  expect(response.status).toBe(code);
  const output = await response.text();
  const error = ApiErrorSchema.parse(JSON.parse(output));
  if (field) expect(error.error.details).toContainEqual({ path: field, message: invalidMessage });
  for (const text of [booking.purpose, description, note]) expect(output).not.toContain(text);
}

async function request(input = booking) {
  const response = await post(bookings, input, teacher);
  expect(response.status).toBe(201);
  return FacilityBookingSchema.parse(await response.json());
}

function addSlot(timeZone: string, date: string, start: string, end: string) {
  const index = mockDb.institutions.findIndex((row) => row.tenantId === tenantId);
  const institution = mockDb.institutions[index]!;
  mockDb.institutions[index] = { ...institution, locale: { ...institution.locale, timeZone } };
  const slot = mockDb.timetableSlots.find((row) => row.tenantId === tenantId)!;
  mockDb.timetableSlots.push({
    ...slot,
    id: crypto.randomUUID(),
    roomId: booking.roomId,
    weekday: new Date(`${date}T00:00:00Z`).getUTCDay() || 7,
    start,
    end,
    effectiveFrom: date,
    effectiveTo: date,
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(date));
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("creates an owner request, validates room and capacity, and scopes cancels", async () => {
  const created = await request();
  expect(created).toMatchObject({ status: "requested", bookedByPersonId: PERSON.rvTom });
  const invalidRequests = [
    [{ attendees: 5000 }, "attendees"],
    [{ roomId: ROOM.nb[0] }, "roomId"],
    [{ startsAt: "2029-12-31T23:00:00Z", endsAt: date }, "startsAt"],
  ] as const;
  for (const [changes, field] of invalidRequests)
    await failure(post(bookings, { ...booking, ...changes }, teacher), 422, field);
  await failure(post(bookingDecision(created.id), { decision: "confirmed" }, teacher), 403);
  await failure(post(cancel(FACILITY_BOOKING.rvConfirmedAfternoon), {}, teacher), 404);
  await failure(post(cancel(FACILITY_BOOKING.nbRequested), {}), 404);
  const cancelled = await post(cancel(created.id), {}, teacher);
  expect(cancelled.status).toBe(200);
  expect(FacilityBookingSchema.parse(await cancelled.json()).status).toBe("cancelled");
  await failure(post(cancel(FACILITY_BOOKING.rvConfirmedMorning), {}, teacher), 409);
});

it("checks confirmed overlaps at request and serializes conflicting confirmations", async () => {
  const first = await request();
  const second = await request();
  await failure(post(bookingDecision(first.id), { decision: "rejected" }), 422, "rejectionNote");
  const decisions = await Promise.all(
    [first, second].map(({ id }) => post(bookingDecision(id), { decision: "confirmed" })),
  );
  expect(decisions.map(({ status: code }) => code).sort()).toEqual([200, 409]);
  const result = decisions.find(({ status: code }) => code === 200)!;
  const confirmed = FacilityBookingSchema.parse(await result.json());
  expect(confirmed).toMatchObject({ status: "confirmed", decidedAt: expect.any(String) });
  await failure(
    post(bookingDecision(confirmed.id), { decision: "rejected", rejectionNote: note }),
    409,
  );
  await failure(post(bookings, booking, teacher), 409);
  const release = await post(cancel(confirmed.id), {}, teacher);
  expect(FacilityBookingSchema.parse(await release.json())).toMatchObject({
    status: "cancelled",
    decidedAt: null,
    decidedByStaffProfileId: null,
  });
  expect((await post(bookings, booking, teacher)).status).toBe(201);
});

it("checks the timetable on every local day and treats end times as exclusive", async () => {
  addSlot("Asia/Kolkata", "2030-01-14", "00:00", "00:30");
  const late = { ...booking, startsAt: "2030-01-13T18:20:00Z", endsAt: "2030-01-13T18:30:00Z" };
  await failure(post(bookings, { ...late, endsAt: "2030-01-13T18:30:00.000001Z" }, teacher), 409);
  const accepted = await request(late);
  addSlot("Asia/Kolkata", "2030-01-13", "23:55", "23:59");
  await failure(post(bookingDecision(accepted.id), { decision: "confirmed" }), 409);
});

it("blocks both copies of a local timetable slot in a repeated hour", async () => {
  addSlot("Europe/London", "2030-10-27", "01:10", "01:20");
  for (const hour of ["00", "01"]) {
    const input = {
      ...booking,
      startsAt: `2030-10-27T${hour}:11:00Z`,
      endsAt: `2030-10-27T${hour}:12:00Z`,
    };
    await failure(post(bookings, input, teacher), 409);
  }
});

it("deduplicates ticket replays and protects the reporter's ticket", async () => {
  const input = ticket();
  const uppercase = { ...input, clientId: input.clientId.toUpperCase() };
  const original = await post(tickets, uppercase, teacher, "original");
  expect(original.status).toBe(201);
  const row = MaintenanceTicketSchema.parse(await original.json());
  expect(row).toMatchObject({
    status: "open",
    assignedToStaffProfileId: null,
    reportedByPersonId: PERSON.rvTom,
    clientId: input.clientId,
  });
  const index = mockDb.maintenanceTickets.findIndex(({ id }) => id === row.id);
  const current = { ...row, priority: "high" as const };
  mockDb.maintenanceTickets[index] = current;
  for (const key of ["original", "new-key"]) {
    const replay = await post(tickets, input, teacher, key);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(current);
  }
  expect(
    mockDb.maintenanceTickets.filter(({ clientId }) => clientId === input.clientId),
  ).toHaveLength(1);
  await failure(post(tickets, input), 404);
  await failure(post(tickets, { ...ticket(), roomId: null }, teacher), 422, "locationText");
  await failure(
    post(status(row.id), { status: "assigned", assignedToStaffProfileId: "staff" }, teacher),
    403,
  );
  expect(mockDb.maintenanceAiTriages.some(({ ticketId }) => ticketId === row.id)).toBe(false);
});

it("assigns active staff, enforces workflow, and preserves the resolution when closing", async () => {
  const opened = await post(tickets, ticket(), teacher);
  const { id } = MaintenanceTicketSchema.parse(await opened.json());
  const profile = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenantId && row.personId === PERSON.rvTom && row.kind === "staff",
  )!;
  const assign = { status: "assigned", assignedToStaffProfileId: profile.id };
  await failure(
    post(status(id), { ...assign, assignedToStaffProfileId: "missing-staff" }),
    422,
    "assignedToStaffProfileId",
  );
  for (const input of [assign, { status: "in_progress" }, { status: "on_hold" }]) {
    const response = await post(status(id), input);
    expect(response.status).toBe(200);
    expect(MaintenanceTicketSchema.parse(await response.json()).status).toBe(input.status);
  }
  await failure(post(status(id), { status: "resolved" }), 422, "resolutionNote");
  const resolved = await post(status(id), { status: "resolved", resolutionNote: note });
  expect(resolved.status).toBe(200);
  const resolution = MaintenanceTicketSchema.parse(await resolved.json());
  const closed = await post(status(id), { status: "closed" });
  expect(MaintenanceTicketSchema.parse(await closed.json())).toMatchObject({
    status: "closed",
    assignedToStaffProfileId: profile.id,
    resolvedAt: resolution.resolvedAt,
    resolutionNote: note,
  });
  await failure(post(status(id), { status: "in_progress" }), 409);
});

it("applies a human triage decision without changing assignment or workflow", async () => {
  const id = MAINTENANCE_AI_TRIAGE.rvPlumbing;
  const index = mockDb.maintenanceAiTriages.findIndex((row) => row.id === id);
  const original = mockDb.maintenanceAiTriages[index]!;
  mockDb.maintenanceAiTriages[index] = {
    ...original,
    decision: "pending",
    finalCategory: null,
    finalPriority: null,
    decidedAt: null,
    decidedByStaffProfileId: null,
  };
  const ticketBefore = mockDb.maintenanceTickets.find((row) => row.id === original.ticketId)!;
  await failure(post(triageDecision(id), { decision: "edited" }), 422, "finalCategory");
  const result = await post(triageDecision(id), { decision: "accepted" });
  expect(result.status).toBe(200);
  expect(MaintenanceAiTriageSchema.parse(await result.json()).decision).toBe("accepted");
  expect(mockDb.maintenanceTickets.find((row) => row.id === original.ticketId)).toMatchObject({
    category: original.suggestedCategory,
    priority: original.suggestedPriority,
    assignedToStaffProfileId: ticketBefore.assignedToStaffProfileId,
    status: ticketBefore.status,
  });
  await failure(post(triageDecision(id), { decision: "accepted" }), 409);
});

it("denies learners and guardians on all writes and checks entitlements and replay keys", async () => {
  const paths = [
    bookings,
    bookingDecision(FACILITY_BOOKING.rvConfirmedMorning),
    cancel(FACILITY_BOOKING.rvConfirmedMorning),
    tickets,
    status(MAINTENANCE_TICKET.rvIt),
    triageDecision(MAINTENANCE_AI_TRIAGE.rvPlumbing),
  ];
  for (const user of [USER.rvGrace, USER.rvOliver])
    for (const path of paths) await failure(post(path, {}, user), 403);
  for (const path of [bookingDecision, status, triageDecision])
    await failure(post(path("missing"), {}), 404);
  const before = mockDb.facilityBookings.length;
  const responses = await Promise.all([
    post(bookings, booking, teacher, "same"),
    post(bookings, booking, teacher, "same"),
  ]);
  expect(responses.map(({ status: code }) => code)).toEqual([201, 201]);
  expect(await responses[0]!.json()).toEqual(await responses[1]!.json());
  expect(mockDb.facilityBookings).toHaveLength(before + 1);
  const index = mockDb.entitlements.findIndex(
    (row) => row.tenantId === tenantId && row.moduleId === "M59",
  );
  mockDb.entitlements[index] = { ...mockDb.entitlements[index]!, enabled: false };
  for (const path of paths) await failure(post(path, {}), 403);
  await failure(post(bookings, booking, teacher, "same"), 403);
});
