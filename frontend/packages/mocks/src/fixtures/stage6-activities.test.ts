import {
  AttendeeKindSchema,
  CampusEventKindSchema,
  CampusEventSchema,
  CampusEventStatusSchema,
  ClubMembershipSchema,
  ClubRoleSchema,
  ClubSchema,
  EventPlanDecisionSchema,
  EventPlanDraftSchema,
  EventRegistrationSchema,
  HousePointSchema,
  HouseSchema,
  RegistrationStatusSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { CAMPUS_EVENTS, CLUB_MEMBERSHIPS, CLUBS } from "./activities";
import { EVENT_PLAN_DRAFTS, EVENT_REGISTRATIONS, HOUSE_POINTS, HOUSES } from "./activities-2";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-activities";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, INSTITUTIONS } from "./tenants";

const fixtureSets = [
  [CampusEventSchema, CAMPUS_EVENTS, IDS.CAMPUS_EVENT],
  [ClubSchema, CLUBS, IDS.CLUB],
  [ClubMembershipSchema, CLUB_MEMBERSHIPS, IDS.CLUB_MEMBERSHIP],
  [EventRegistrationSchema, EVENT_REGISTRATIONS, IDS.EVENT_REGISTRATION],
  [HouseSchema, HOUSES, IDS.HOUSE],
  [HousePointSchema, HOUSE_POINTS, IDS.HOUSE_POINT],
  [EventPlanDraftSchema, EVENT_PLAN_DRAFTS, IDS.EVENT_PLAN_DRAFT],
] as const;

const tenants = new Set<string>(Object.values(TENANT));
const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learnerKeys = Object.keys(LEARNER) as (keyof typeof LEARNER)[];
const learnerPeople = new Map<string, string>(
  learnerKeys.map((key) => [LEARNER[key], PERSON[key]]),
);
const learnerTenants = new Map<string, string>(
  ROLE_PROFILES.filter((row) => row.kind === "learner").map((row) => [row.personId, row.tenantId]),
);
const campuses = new Map<string, string>(CAMPUSES.map((row) => [row.id, row.tenantId]));
const currencies = new Map<string, string>(
  INSTITUTIONS.map((row) => [row.tenantId, row.locale.currency]),
);
const events = new Map(CAMPUS_EVENTS.map((row) => [row.id, row]));
const clubs = new Map(CLUBS.map((row) => [row.id, row]));
const houses = new Map(HOUSES.map((row) => [row.id, row]));

function expectStaff(profileId: string, tenantId: string, rowId: string) {
  expect(profiles.get(profileId), rowId).toMatchObject({ tenantId, kind: "staff" });
}

describe("Stage 6 M64 fixtures (NEX-545)", () => {
  it("parses every row and uses every stable ID exactly once", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(tenants.has(row.tenantId), row.id).toBe(true);
        allIds.push(row.id);
      }
      const stableIds = Object.values(ids).flatMap((group) => Object.values(group));
      expect(rows.map((row) => row.id).sort()).toEqual(stableIds.sort());
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("gives each tenant free and paid events with valid campuses, audiences and staff", () => {
    expect(new Set(CAMPUS_EVENTS.map((row) => row.kind))).toEqual(
      new Set(CampusEventKindSchema.options),
    );
    expect(new Set(CAMPUS_EVENTS.map((row) => row.status))).toEqual(
      new Set(CampusEventStatusSchema.options),
    );
    expect(CAMPUS_EVENTS.some((row) => row.capacity === null)).toBe(true);
    for (const tenantId of tenants) {
      const ownEvents = CAMPUS_EVENTS.filter((row) => row.tenantId === tenantId);
      expect(ownEvents.length, tenantId).toBeGreaterThanOrEqual(2);
      expect(
        ownEvents.some((row) => row.ticketPrice === null),
        tenantId,
      ).toBe(true);
      expect(
        ownEvents.some((row) => (row.ticketPrice ?? 0) > 0),
        tenantId,
      ).toBe(true);
    }
    for (const row of CAMPUS_EVENTS) {
      if (row.campusId !== null) expect(campuses.get(row.campusId), row.id).toBe(row.tenantId);
      if (row.audiences.includes("alumni")) {
        expect([TENANT.riverside, TENANT.northbridge], row.id).toContain(row.tenantId);
      }
      expectStaff(row.createdByStaffProfileId, row.tenantId, row.id);
      if (row.ticketPrice !== null) {
        expect(Number.isInteger(row.ticketPrice), row.id).toBe(true);
        expect(row.currency, row.id).toBe(currencies.get(row.tenantId));
      }
    }
  });

  it("links clubs to their leaders and learners without duplicate open memberships", () => {
    const earlyYears = TENANT.littleSteps;
    for (const tenantId of tenants) {
      const ownClubs = CLUBS.filter((row) => row.tenantId === tenantId);
      if (tenantId === earlyYears) {
        expect(ownClubs.length).toBeLessThanOrEqual(1);
      } else {
        expect(ownClubs.length, tenantId).toBeGreaterThanOrEqual(1);
      }
    }
    expect(CLUBS.some((row) => !row.active)).toBe(true);
    expect(new Set(CLUB_MEMBERSHIPS.map((row) => row.role))).toEqual(
      new Set(ClubRoleSchema.options),
    );
    expect(CLUB_MEMBERSHIPS.some((row) => row.leftOn !== null)).toBe(true);
    const openMemberships = CLUB_MEMBERSHIPS.filter((row) => row.leftOn === null);
    expect(new Set(openMemberships.map((row) => `${row.clubId}/${row.learnerId}`)).size).toBe(
      openMemberships.length,
    );
    for (const club of CLUBS) {
      for (const leader of club.leaderStaffProfileIds) expectStaff(leader, club.tenantId, club.id);
    }
    for (const membership of CLUB_MEMBERSHIPS) {
      expect(clubs.get(membership.clubId), membership.id).toMatchObject({
        tenantId: membership.tenantId,
      });
      expect(learnerTenants.get(learnerPeople.get(membership.learnerId) ?? ""), membership.id).toBe(
        membership.tenantId,
      );
      if (membership.tenantId === earlyYears) expect(membership.role).not.toBe("captain");
    }
  });

  it("links ticket holders to their tenant and validates provider references", () => {
    expect(new Set(EVENT_REGISTRATIONS.map((row) => row.tenantId))).toEqual(tenants);
    expect(new Set(EVENT_REGISTRATIONS.map((row) => row.attendeeKind))).toEqual(
      new Set(AttendeeKindSchema.options),
    );
    expect(new Set(EVENT_REGISTRATIONS.map((row) => row.status))).toEqual(
      new Set(RegistrationStatusSchema.options),
    );
    for (const row of EVENT_REGISTRATIONS) {
      const event = events.get(row.eventId);
      expect(event, row.id).toMatchObject({ tenantId: row.tenantId });
      expect(row.payment, row.id).toBe(event?.ticketPrice === null ? "free" : "online");
      expect(row.walletEntryId, row.id).toBeNull();
      if (row.payment === "online") {
        expect(row.providerReference, row.id).toMatch(/^evt_pay_[a-z]{2}_\d{2}$/);
      }
      if (row.attendeeKind === "guardian") {
        expect(
          GUARDIAN_RELATIONSHIPS.some(
            (link) => link.guardianPersonId === row.attendeeRefId && link.tenantId === row.tenantId,
          ),
          row.id,
        ).toBe(true);
      }
      if (row.attendeeKind === "staff" || row.attendeeKind === "learner") {
        const profile = profiles.get(row.attendeeRefId ?? "");
        expect(profile, row.id).toMatchObject({ tenantId: row.tenantId, kind: row.attendeeKind });
        if (row.attendeeKind === "learner") {
          expect([...learnerPeople.values()], row.id).toContain(profile?.personId);
        }
      }
    }
  });

  it("keeps door check-ins inside event windows and waitlists only full events", () => {
    expect(EVENT_REGISTRATIONS.filter((row) => row.clientId !== null)).toMatchObject([
      { status: "attended" },
    ]);
    expect(EVENT_REGISTRATIONS.some((row) => row.status === "waitlisted")).toBe(true);
    for (const event of CAMPUS_EVENTS) {
      const registrations = EVENT_REGISTRATIONS.filter((row) => row.eventId === event.id);
      const occupied = registrations
        .filter((row) => row.status === "registered" || row.status === "attended")
        .reduce((total, row) => total + row.ticketCount, 0);
      if (event.capacity !== null) expect(occupied, event.id).toBeLessThanOrEqual(event.capacity);
      if (registrations.some((row) => row.status === "waitlisted")) {
        expect(event.capacity, event.id).toBe(occupied);
      }
      for (const row of registrations) {
        if (row.checkedInAt !== null) {
          const checkIn = Date.parse(row.checkedInAt);
          expect(checkIn, row.id).toBeGreaterThanOrEqual(Date.parse(event.startsAt));
          expect(checkIn, row.id).toBeLessThanOrEqual(Date.parse(event.endsAt));
        }
      }
    }
  });

  it("awards points to active houses and preserves the duplicate alongside its reversal", () => {
    for (const tenantId of [TENANT.littleSteps, TENANT.riverside, TENANT.harmony]) {
      const count = HOUSES.filter((row) => row.tenantId === tenantId).length;
      expect(count, tenantId).toBeGreaterThanOrEqual(2);
      expect(count, tenantId).toBeLessThanOrEqual(4);
    }
    expect(HOUSES.some((row) => !row.active)).toBe(true);
    expect(HOUSE_POINTS.some((row) => row.learnerId !== null)).toBe(true);
    expect(HOUSE_POINTS.some((row) => row.eventId !== null)).toBe(true);
    for (const row of HOUSE_POINTS) {
      expect(houses.get(row.houseId), row.id).toMatchObject({
        tenantId: row.tenantId,
        active: true,
      });
      expectStaff(row.awardedByStaffProfileId, row.tenantId, row.id);
      if (row.learnerId !== null) {
        expect(learnerTenants.get(learnerPeople.get(row.learnerId) ?? ""), row.id).toBe(
          row.tenantId,
        );
      }
      if (row.eventId !== null) {
        expect(events.get(row.eventId)?.tenantId, row.id).toBe(row.tenantId);
      }
    }
    const original = HOUSE_POINTS.find((row) => row.id === IDS.HOUSE_POINT.rv.relay);
    const duplicate = HOUSE_POINTS.find((row) => row.id === IDS.HOUSE_POINT.rv.duplicate);
    if (!original || !duplicate) throw new Error("Missing original or duplicate relay award");
    const reversal = HOUSE_POINTS.filter((row) => row.points < 0);
    expect(duplicate).toMatchObject({
      houseId: original.houseId,
      learnerId: original.learnerId,
      eventId: original.eventId,
      awardedByStaffProfileId: original.awardedByStaffProfileId,
      points: original.points,
      reason: original.reason,
    });
    expect(reversal).toMatchObject([
      {
        id: IDS.HOUSE_POINT.rv.correction,
        tenantId: duplicate.tenantId,
        houseId: duplicate.houseId,
        learnerId: duplicate.learnerId,
        eventId: duplicate.eventId,
        awardedByStaffProfileId: duplicate.awardedByStaffProfileId,
        points: -duplicate.points,
        reason: "Correction: duplicate entry",
      },
    ]);
    expect(Date.parse(reversal[0]?.at ?? "")).toBeGreaterThan(Date.parse(duplicate.at));
  });

  it("covers every AI draft decision with same-tenant references and aggregate reasons", () => {
    expect(EVENT_PLAN_DRAFTS.map((row) => row.decision).sort()).toEqual(
      [...EventPlanDecisionSchema.options].sort(),
    );
    expect(EVENT_PLAN_DRAFTS.filter((row) => row.eventId === null)).toHaveLength(1);
    for (const row of EVENT_PLAN_DRAFTS) {
      expect(row.aiGenerated, row.id).toBe(true);
      if (row.eventId !== null) {
        expect(events.get(row.eventId)?.tenantId, row.id).toBe(row.tenantId);
      }
      for (const reason of row.reasons) expect(reason, row.id).toMatch(/^Past attendance\b/);
      if (row.decidedByStaffProfileId !== null) {
        expectStaff(row.decidedByStaffProfileId, row.tenantId, row.id);
        expect(Date.parse(row.decidedAt ?? ""), row.id).toBeGreaterThan(Date.parse(row.createdAt));
      }
    }
  });

  it("keeps phone numbers, emails and learner names out of fixture text", () => {
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(
      /\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/,
    );
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);

    const narrative = [
      ...EVENT_REGISTRATIONS.map((row) => row.guestName),
      ...HOUSE_POINTS.map((row) => row.reason),
      ...EVENT_PLAN_DRAFTS.flatMap((row) => [
        ...row.reasons,
        ...row.sections.flatMap((section) => [section.title, section.body]),
      ]),
    ].join(" ");
    for (const key of learnerKeys) {
      const givenName = key.slice(2);
      expect(narrative).not.toMatch(new RegExp(`\\b${givenName}\\b`, "i"));
      expect(narrative).not.toContain(PERSON[key]);
      expect(narrative).not.toContain(LEARNER[key]);
    }
  });
});
