import { describe, expect, it } from "vitest";
import {
  CampusEventSchema,
  CampusEventInputSchema,
  CampusEventPatchSchema,
  ClubInputSchema,
  ClubPatchSchema,
  ClubMembershipInputSchema,
  EventRegistrationInputSchema,
  DoorCheckInInputSchema,
  HousePointInputSchema,
  EventPlanDecisionInputSchema,
  ClubMembershipSchema,
  ClubSchema,
  EventPlanDraftSchema,
  EventRegistrationSchema,
  HousePointSchema,
  HouseSchema,
  type CampusEvent,
  type EventPlanDraft,
  type EventRegistration,
  type HousePoint,
} from "./activities";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const cultural: CampusEvent = {
  id: "ev-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  title: "Annual cultural evening",
  kind: "cultural",
  startsAt: "2026-12-20T12:30:00Z",
  endsAt: "2026-12-20T15:30:00Z",
  venue: "Main auditorium",
  audiences: ["learners", "guardians"],
  capacity: 600,
  ticketPrice: null,
  currency: null,
  status: "published",
  createdByStaffProfileId: "sp-1",
  createdAt: "2026-11-20T04:00:00Z",
  updatedAt: "2026-11-25T04:00:00Z",
};
const openDay: CampusEvent = {
  ...cultural,
  id: "ev-2",
  campusId: null,
  title: "Open day",
  kind: "open_day",
  audiences: ["public"],
  capacity: null,
  ticketPrice: 10_000,
  currency: "INR",
};

const club = {
  id: "cl-1",
  tenantId: "ten-ax",
  name: "Robotics club",
  category: "STEM",
  leaderStaffProfileIds: ["sp-2", "sp-3"],
  meetingPattern: "Thursdays 15:30",
  maxMembers: 24,
  active: true,
};

const walletTicket: EventRegistration = {
  id: "er-1",
  tenantId: "ten-ax",
  eventId: "ev-2",
  attendeeKind: "guardian",
  attendeeRefId: "gdn-1",
  guestName: null,
  status: "registered",
  ticketCount: 2,
  payment: "wallet",
  walletEntryId: "we-7",
  providerReference: null,
  checkedInAt: null,
  clientId: null,
  createdAt: "2026-12-01T04:00:00Z",
  updatedAt: "2026-12-01T04:00:00Z",
};
const guestAttended: EventRegistration = {
  ...walletTicket,
  id: "er-3",
  attendeeKind: "guest",
  attendeeRefId: null,
  guestName: "Meera Iyer",
  status: "attended",
  ticketCount: 1,
  payment: "online",
  walletEntryId: null,
  providerReference: "PG-4411",
  checkedInAt: "2026-12-20T12:40:00Z",
  clientId: "f90a1b2c-3d4e-4f69-8a7b-e6f708192a3b",
  updatedAt: "2026-12-20T12:40:00Z",
};

const plusTen: HousePoint = {
  id: "hp-1",
  tenantId: "ten-ax",
  houseId: "h-1",
  points: 10,
  reason: "Won the quiz",
  learnerId: null,
  eventId: "ev-1",
  awardedByStaffProfileId: "sp-1",
  at: "2026-12-20T15:00:00Z",
};

const draft: EventPlanDraft = {
  id: "ep-1",
  tenantId: "ten-ax",
  eventId: "ev-1",
  aiGenerated: true,
  sections: [
    { title: "Run of show", body: "17:30 welcome, 17:40 junior choir, 18:10 drama" },
    { title: "Volunteers", body: "Six staff at the doors, two first-aiders" },
  ],
  reasons: ["Built from last year's programme and the 600-seat venue"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-11-20T05:00:00Z",
};

describe("activities contracts accept the M64 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a free cultural evening", CampusEventSchema, cultural],
    ["a paid public open day", CampusEventSchema, openDay],
    ["a robotics club with two leaders", ClubSchema, club],
    [
      "a captain",
      ClubMembershipSchema,
      {
        id: "cm-1",
        tenantId: "ten-ax",
        clubId: "cl-1",
        learnerId: "lrn-1",
        role: "captain",
        joinedOn: "2026-06-10",
        leftOn: null,
      },
    ],
    ["a registered wallet ticket", EventRegistrationSchema, walletTicket],
    [
      "a waitlisted learner",
      EventRegistrationSchema,
      {
        ...walletTicket,
        id: "er-2",
        attendeeKind: "learner",
        attendeeRefId: "rp-learner-1",
        status: "waitlisted",
        ticketCount: 1,
        payment: "free",
        walletEntryId: null,
      },
    ],
    ["a guest attended with an offline check-in", EventRegistrationSchema, guestAttended],
    [
      "a house",
      HouseSchema,
      { id: "h-1", tenantId: "ten-ax", name: "Kaveri", colour: "#1F6FEB", active: true },
    ],
    ["+10 house points", HousePointSchema, plusTen],
    [
      "−5 house points",
      HousePointSchema,
      {
        ...plusTen,
        id: "hp-2",
        points: -5,
        reason: "Late to assembly",
        learnerId: "lrn-1",
        eventId: null,
      },
    ],
    ["a pending plan draft", EventPlanDraftSchema, draft],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("activities contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", CampusEventSchema, { ...cultural, budget: 1 }],
    ["endsAt = startsAt", CampusEventSchema, { ...cultural, endsAt: cultural.startsAt }],
    ["a price without currency", CampusEventSchema, { ...openDay, currency: null }],
    [
      "duplicate audiences",
      CampusEventSchema,
      { ...cultural, audiences: ["learners", "learners"] },
    ],
    ["duplicate leaders", ClubSchema, { ...club, leaderStaffProfileIds: ["sp-2", "sp-2"] }],
    [
      "a guest with a ref id",
      EventRegistrationSchema,
      { ...guestAttended, attendeeRefId: "gdn-9" },
    ],
    ["a guest without name", EventRegistrationSchema, { ...guestAttended, guestName: null }],
    [
      "attended without checkedInAt",
      EventRegistrationSchema,
      { ...guestAttended, checkedInAt: null },
    ],
    [
      "a wallet payment without entry",
      EventRegistrationSchema,
      { ...walletTicket, walletEntryId: null },
    ],
    [
      "an online payment without reference",
      EventRegistrationSchema,
      { ...guestAttended, providerReference: null },
    ],
    [
      "a lowercase colour",
      HouseSchema,
      { id: "h-1", tenantId: "ten-ax", name: "Kaveri", colour: "#1f6feb", active: true },
    ],
    ["0 points", HousePointSchema, { ...plusTen, points: 0 }],
    [
      "13 sections",
      EventPlanDraftSchema,
      { ...draft, sections: Array.from({ length: 13 }, () => draft.sections[0]) },
    ],
    ["aiGenerated false", EventPlanDraftSchema, { ...draft, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict M64 write inputs", () => {
  const event = {
    campusId: cultural.campusId,
    title: cultural.title,
    kind: cultural.kind,
    startsAt: cultural.startsAt,
    endsAt: cultural.endsAt,
    venue: cultural.venue,
    audiences: cultural.audiences,
    capacity: cultural.capacity,
    ticketPrice: null,
    currency: null,
  };
  expect(CampusEventInputSchema.parse(event)).toEqual(event);
  expect(CampusEventInputSchema.safeParse({ ...event, endsAt: event.startsAt }).success).toBe(
    false,
  );
  expect(CampusEventPatchSchema.safeParse({}).success).toBe(false);
  expect(CampusEventPatchSchema.parse({ status: "published" })).toEqual({ status: "published" });
  expect(ClubInputSchema.safeParse(club).success).toBe(false);
  expect(ClubPatchSchema.parse({ active: false })).toEqual({ active: false });
  expect(
    ClubMembershipInputSchema.parse({ clubId: "cl-1", learnerId: "lrn-1", role: "member" }),
  ).toBeTruthy();
  expect(
    EventRegistrationInputSchema.safeParse({
      eventId: "ev-1",
      attendeeKind: "guest",
      attendeeRefId: null,
      guestName: "Guest",
      ticketCount: 1,
      payment: "online",
      providerReference: null,
    }).success,
  ).toBe(false);
  expect(
    DoorCheckInInputSchema.safeParse({
      at: guestAttended.checkedInAt,
      clientId: guestAttended.clientId,
    }).success,
  ).toBe(false);
  expect(
    HousePointInputSchema.safeParse({
      houseId: "h-1",
      points: 0,
      reason: "Reason",
      learnerId: null,
      eventId: null,
    }).success,
  ).toBe(false);
  expect(EventPlanDecisionInputSchema.safeParse({ decision: "edited" }).success).toBe(false);
  expect(
    EventPlanDecisionInputSchema.parse({ decision: "edited", sections: draft.sections }),
  ).toBeTruthy();
});
