import {
  AlumniEventSchema,
  AlumnusSchema,
  AppealDraftSchema,
  CampaignSchema,
  DonationSchema,
  DonorSegmentSchema,
  EndowmentFundSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { ALUMNI, ALUMNI_EVENTS, ENDOWMENT_FUNDS } from "./alumni";
import { APPEAL_DRAFTS, CAMPAIGNS, DONATIONS, DONOR_SEGMENTS } from "./alumni-2";
import { PERSON, TENANT } from "./ids";
import { LEARNER, PROGRAM } from "./ids-stage3";
import * as IDS from "./ids-stage6-alumni";
import { ROLE_PROFILES } from "./role-profiles";
import { INSTITUTIONS } from "./tenants";
import { GATE_STAFF } from "./visitors-gate";

const fixtureSets = [
  [AlumnusSchema, ALUMNI, IDS.ALUMNUS],
  [AlumniEventSchema, ALUMNI_EVENTS, IDS.ALUMNI_EVENT],
  [EndowmentFundSchema, ENDOWMENT_FUNDS, IDS.ENDOWMENT_FUND],
  [CampaignSchema, CAMPAIGNS, IDS.CAMPAIGN],
  [DonationSchema, DONATIONS, IDS.DONATION],
  [DonorSegmentSchema, DONOR_SEGMENTS, IDS.DONOR_SEGMENT],
  [AppealDraftSchema, APPEAL_DRAFTS, IDS.APPEAL_DRAFT],
] as const;

const tenants = { nb: TENANT.northbridge, rv: TENANT.riverside };
const learnerPeople = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [LEARNER[key], PERSON[key]]),
);

describe("Stage 6 M70 fixtures (NEX-551)", () => {
  it("parses every row and matches unique stable tenant IDs", () => {
    const allIds: string[] = [];
    const seenTenants = new Set<string>();
    for (const [schema, rows, ids] of fixtureSets) {
      const expected = Object.entries(ids).flatMap(([tenant, values]) =>
        Object.values(values).map((id) => ({
          id,
          tenantId: tenants[tenant as keyof typeof tenants],
        })),
      );
      expect(rows).toHaveLength(expected.length);
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(expected).toContainEqual({ id: row.id, tenantId: row.tenantId });
        seenTenants.add(row.tenantId);
        allIds.push(row.id);
      }
    }
    expect(seenTenants).toEqual(new Set(Object.values(tenants)));
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("links the existing learner and programme and protects alumni contact details", () => {
    expect(ALUMNI.filter((row) => row.tenantId === tenants.nb)).toHaveLength(3);
    expect(ALUMNI.filter((row) => row.tenantId === tenants.rv)).toHaveLength(2);
    expect(ALUMNI.filter((row) => row.learnerId !== null)).toHaveLength(1);
    expect(ALUMNI.filter((row) => row.programmeId !== null)).toHaveLength(1);
    expect(new Set(ALUMNI.map((row) => row.status))).toEqual(
      new Set(["active", "unsubscribed", "deceased"]),
    );
    expect(ALUMNI.filter((row) => row.consentToContact).length).toBeGreaterThanOrEqual(2);
    for (const row of ALUMNI) {
      if (row.learnerId === null) {
        expect(row.personId).toBeNull();
      } else {
        expect(row.personId).toBe(learnerPeople.get(row.learnerId));
        expect(ROLE_PROFILES).toContainEqual(
          expect.objectContaining({
            personId: row.personId,
            tenantId: row.tenantId,
            kind: "learner",
          }),
        );
      }
      if (row.programmeId !== null) {
        expect(row.programmeId).toBe(
          row.tenantId === tenants.nb ? PROGRAM.northbridge : PROGRAM.riverside,
        );
      }
      if (!row.consentToContact) {
        expect(row.email).toBeNull();
        expect(row.phone).toBeNull();
        expect(row.consentAt).toBeNull();
      }
      if (row.email !== null) expect(row.email).toMatch(/@example\.(com|org)$/);
      if (row.phone !== null) expect(row.phone).toMatch(/^\+155555501\d{2}$/);
    }
  });

  it("covers event modes and statuses, plus restricted endowments", () => {
    expect(ALUMNI_EVENTS.map((row) => row.mode).sort()).toEqual(["hybrid", "in_person", "online"]);
    expect(ALUMNI_EVENTS.map((row) => row.status).sort()).toEqual([
      "cancelled",
      "completed",
      "published",
    ]);
    expect(ALUMNI_EVENTS.filter((row) => row.capacity === null)).toHaveLength(1);
    for (const row of ALUMNI_EVENTS) expect(row.venue === null).toBe(row.mode === "online");
    expect(ENDOWMENT_FUNDS.filter((row) => row.tenantId === tenants.nb)).toHaveLength(2);
    expect(ENDOWMENT_FUNDS.filter((row) => row.tenantId === tenants.rv)).toHaveLength(1);
    expect(ENDOWMENT_FUNDS.filter((row) => row.restricted)).toEqual([
      expect.objectContaining({ tenantId: tenants.nb }),
    ]);
  });

  it("links gifts and campaigns to same-tenant funds and uses tenant currencies", () => {
    expect(CAMPAIGNS.map((row) => row.status).sort()).toEqual(["closed", "draft", "live"]);
    expect(CAMPAIGNS.some((row) => row.fundId === null)).toBe(true);
    expect(CAMPAIGNS.some((row) => row.fundId !== null)).toBe(true);
    for (const row of [...CAMPAIGNS, ...DONATIONS]) {
      if (row.fundId !== null) {
        expect(ENDOWMENT_FUNDS).toContainEqual(
          expect.objectContaining({ id: row.fundId, tenantId: row.tenantId }),
        );
      }
    }
    for (const row of [...ENDOWMENT_FUNDS, ...CAMPAIGNS, ...DONATIONS]) {
      const institution = INSTITUTIONS.find((item) => item.tenantId === row.tenantId);
      expect(row.currency).toBe(institution?.locale.currency);
      const amount = "corpus" in row ? row.corpus : "goal" in row ? row.goal : row.amount;
      expect(Number.isInteger(amount)).toBe(true);
    }
    expect(DONATIONS).toHaveLength(5);
    expect(new Set(DONATIONS.map((row) => row.method))).toEqual(
      new Set(["online", "bank_transfer", "cheque", "cash"]),
    );
    expect(DONATIONS.filter((row) => row.alumnusId === null)).toHaveLength(1);
    expect(DONATIONS.filter((row) => row.anonymous)).toHaveLength(1);
    expect(DONATIONS.filter((row) => row.refundedAt !== null)).toHaveLength(1);
    expect(DONATIONS.filter((row) => row.receiptNumber === null)).toHaveLength(1);
    for (const row of DONATIONS) {
      if (row.alumnusId !== null) {
        expect(ALUMNI).toContainEqual(
          expect.objectContaining({ id: row.alumnusId, tenantId: row.tenantId }),
        );
      }
      if (row.campaignId !== null) {
        expect(CAMPAIGNS).toContainEqual(
          expect.objectContaining({ id: row.campaignId, tenantId: row.tenantId }),
        );
      }
      if (row.method === "online") expect(row.providerReference).toMatch(/^pay_demo_\d{4}$/);
      else expect(row.providerReference).toBeNull();
      if (row.refundedAt !== null) expect(row.refundedAt > row.receivedAt).toBe(true);
    }
  });

  it("limits AI segments to consenting alumni and records human decisions", () => {
    expect(DONOR_SEGMENTS.map((row) => row.decision).sort()).toEqual(["accepted", "pending"]);
    expect(APPEAL_DRAFTS.map((row) => row.decision).sort()).toEqual([
      "edited",
      "pending",
      "rejected",
    ]);
    expect(APPEAL_DRAFTS.filter((row) => row.locale === "hi")).toHaveLength(1);
    for (const row of DONOR_SEGMENTS) {
      expect(row.tenantId).toBe(tenants.nb);
      for (const id of row.alumnusIds) {
        expect(ALUMNI).toContainEqual(
          expect.objectContaining({
            id,
            tenantId: row.tenantId,
            status: "active",
            consentToContact: true,
          }),
        );
      }
    }
    for (const row of APPEAL_DRAFTS) {
      expect(CAMPAIGNS).toContainEqual(
        expect.objectContaining({ id: row.campaignId, tenantId: row.tenantId }),
      );
      for (const alumnus of ALUMNI) {
        expect(row.subject + row.body).not.toContain(alumnus.name);
      }
    }
    for (const row of [...DONOR_SEGMENTS, ...APPEAL_DRAFTS]) {
      expect(row.aiGenerated).toBe(true);
      const decided = row.decision !== "pending";
      expect(row.decidedByStaffProfileId !== null).toBe(decided);
      expect(row.decidedAt !== null).toBe(decided);
      if (row.decidedByStaffProfileId !== null) {
        expect(row.decidedByStaffProfileId).toBe(
          row.tenantId === tenants.nb ? GATE_STAFF.nb : GATE_STAFF.rv,
        );
        expect(ROLE_PROFILES).toContainEqual(
          expect.objectContaining({
            id: row.decidedByStaffProfileId,
            tenantId: row.tenantId,
            kind: "staff",
          }),
        );
      }
      if (row.decidedAt !== null) expect(row.decidedAt >= row.createdAt).toBe(true);
      const text = JSON.stringify(row);
      expect(text).not.toMatch(/wealth|income|religion|caste|gender|disability/i);
    }
  });

  it("contains no long digit strings outside reserved fictional phones", () => {
    for (const [, rows] of fixtureSets) {
      for (const row of rows) {
        const serialized = JSON.stringify(row, (key, value: unknown) =>
          key === "phone" ? null : value,
        );
        expect(serialized).not.toMatch(/\d{8,}/);
      }
    }
  });
});
