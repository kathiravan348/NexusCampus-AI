import {
  CreditTransferSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentSchema,
  InternationalProfileSchema,
  MobilityChecklistSchema,
  VisaRecordSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-international";
import { EXCHANGE_AGREEMENTS, INTERNATIONAL_PROFILES, VISA_RECORDS } from "./international";
import { CREDIT_TRANSFERS, EXCHANGE_ENROLMENTS, MOBILITY_CHECKLISTS } from "./international-2";
import { ROLE_PROFILES } from "./role-profiles";
import { GATE_STAFF } from "./visitors-gate";

const fixtureSets = [
  [InternationalProfileSchema, INTERNATIONAL_PROFILES, IDS.INTL_PROFILE],
  [VisaRecordSchema, VISA_RECORDS, IDS.VISA],
  [ExchangeAgreementSchema, EXCHANGE_AGREEMENTS, IDS.EXCHANGE_AGREEMENT],
  [ExchangeEnrolmentSchema, EXCHANGE_ENROLMENTS, IDS.EXCHANGE_ENROLMENT],
  [CreditTransferSchema, CREDIT_TRANSFERS, IDS.CREDIT_TRANSFER],
  [MobilityChecklistSchema, MOBILITY_CHECKLISTS, IDS.MOBILITY_CHECKLIST],
] as const;

const learnerPeople = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [LEARNER[key], PERSON[key]]),
);

const tenants = { nb: TENANT.northbridge, rv: TENANT.riverside };

describe("Stage 6 M69 fixtures (NEX-550)", () => {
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
        if ("learnerId" in row) {
          expect(
            ROLE_PROFILES.some(
              (profile) =>
                profile.personId === learnerPeople.get(row.learnerId) &&
                profile.tenantId === row.tenantId &&
                profile.kind === "learner",
            ),
          ).toBe(true);
        }
      }
    }
    expect(seenTenants).toEqual(new Set(Object.values(tenants)));
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("covers international profiles and four visa statuses with last-four references", () => {
    expect(INTERNATIONAL_PROFILES.map((row) => row.learnerId).sort()).toEqual(
      [LEARNER.nbSofia, LEARNER.nbAiden, LEARNER.rvMia].sort(),
    );
    expect(INTERNATIONAL_PROFILES.filter((row) => row.secondNationality !== null)).toHaveLength(1);
    expect(INTERNATIONAL_PROFILES.filter((row) => row.passportFileIds.length === 0)).toHaveLength(
      1,
    );
    expect(INTERNATIONAL_PROFILES.filter((row) => row.arrivalOn === null)).toHaveLength(1);
    expect(new Set(INTERNATIONAL_PROFILES.map((row) => row.sponsor)).size).toBe(3);
    expect(VISA_RECORDS.map((row) => row.status).sort()).toEqual([
      "applied",
      "expired",
      "granted",
      "planned",
    ]);
    expect(VISA_RECORDS.filter((row) => row.referenceLast4 === null)).toHaveLength(1);
    for (const visa of VISA_RECORDS) {
      expect(INTERNATIONAL_PROFILES).toContainEqual(
        expect.objectContaining({ learnerId: visa.learnerId, tenantId: visa.tenantId }),
      );
      expect(visa.conditions !== null).toBe(["granted", "expired"].includes(visa.status));
    }
  });

  it("links enrolments to active same-tenant agreements with permitted directions", () => {
    expect(EXCHANGE_AGREEMENTS).toHaveLength(3);
    expect(EXCHANGE_AGREEMENTS).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tenantId: tenants.nb,
          status: "active",
          direction: "both",
          creditSystem: "ects",
        }),
        expect.objectContaining({ tenantId: tenants.nb, status: "draft", direction: "outbound" }),
        expect.objectContaining({
          tenantId: tenants.rv,
          status: "active",
          direction: "inbound",
          creditSystem: "other",
        }),
      ]),
    );
    for (const agreement of EXCHANGE_AGREEMENTS) {
      expect(agreement.seatsPerYear).toBeGreaterThanOrEqual(2);
      expect(agreement.seatsPerYear).toBeLessThanOrEqual(20);
    }
    expect(EXCHANGE_ENROLMENTS.map((row) => row.status).sort()).toEqual([
      "completed",
      "in_progress",
      "nominated",
    ]);
    for (const enrolment of EXCHANGE_ENROLMENTS) {
      const agreement = EXCHANGE_AGREEMENTS.find((row) => row.id === enrolment.agreementId);
      expect(agreement).toMatchObject({ tenantId: enrolment.tenantId, status: "active" });
      expect(["both", enrolment.direction]).toContain(agreement?.direction);
    }
  });

  it("links credit transfers to the same learner and covers all decisions", () => {
    expect(CREDIT_TRANSFERS.map((row) => row.status).sort()).toEqual([
      "approved",
      "rejected",
      "requested",
    ]);
    expect(CREDIT_TRANSFERS.filter((row) => row.exchangeEnrolmentId === null)).toHaveLength(1);
    for (const transfer of CREDIT_TRANSFERS) {
      expect(transfer.tenantId).toBe(tenants.nb);
      expect(transfer.mappedCourseId).toBeNull();
      if (transfer.exchangeEnrolmentId !== null) {
        const enrolment = EXCHANGE_ENROLMENTS.find(
          (row) => row.id === transfer.exchangeEnrolmentId,
        );
        expect(enrolment).toMatchObject({
          tenantId: transfer.tenantId,
          learnerId: transfer.learnerId,
        });
        if (transfer.status === "approved") expect(enrolment?.status).toBe("completed");
      }
      if (transfer.grantedCredits !== null) {
        expect(transfer.grantedCredits).toBeLessThanOrEqual(transfer.externalCredits);
      }
      expect(transfer.evidenceFileIds.length).toBeGreaterThanOrEqual(1);
      expect(transfer.evidenceFileIds.length).toBeLessThanOrEqual(2);
    }
  });

  it("labels AI checklists and records same-tenant human decisions", () => {
    expect(MOBILITY_CHECKLISTS.map((row) => row.decision).sort()).toEqual([
      "accepted",
      "dismissed",
      "pending",
    ]);
    for (const checklist of MOBILITY_CHECKLISTS) {
      expect(checklist.aiGenerated).toBe(true);
      expect(VISA_RECORDS).toContainEqual(
        expect.objectContaining({
          tenantId: checklist.tenantId,
          learnerId: checklist.learnerId,
          country: checklist.destinationCountry,
        }),
      );
    }
    for (const row of [...CREDIT_TRANSFERS, ...MOBILITY_CHECKLISTS]) {
      const decided = "status" in row ? row.status !== "requested" : row.decision !== "pending";
      expect(row.decidedByStaffProfileId !== null).toBe(decided);
      expect(row.decidedAt !== null).toBe(decided);
      if (row.decidedByStaffProfileId !== null) {
        expect(row.decidedByStaffProfileId).toBe(
          row.tenantId === tenants.nb ? GATE_STAFF.nb : GATE_STAFF.rv,
        );
        expect(
          ROLE_PROFILES.find((profile) => profile.id === row.decidedByStaffProfileId),
        ).toMatchObject({
          tenantId: row.tenantId,
          kind: "staff",
        });
      }
      if (row.decidedAt !== null) expect(row.decidedAt >= row.createdAt).toBe(true);
    }
  });

  it("keeps document references opaque and out of checklist text", () => {
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    const fileIds = [
      ...INTERNATIONAL_PROFILES.flatMap((row) => row.passportFileIds),
      ...VISA_RECORDS.flatMap((row) => row.fileIds),
      ...CREDIT_TRANSFERS.flatMap((row) => row.evidenceFileIds),
    ];
    for (const fileId of fileIds) expect(fileId).toMatch(/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/);
    const lastFours = [
      ...INTERNATIONAL_PROFILES.map((row) => row.passportLast4),
      ...VISA_RECORDS.flatMap((row) => (row.referenceLast4 === null ? [] : [row.referenceLast4])),
    ];
    for (const checklist of MOBILITY_CHECKLISTS) {
      const text = JSON.stringify([checklist.items, checklist.reasons]).toLowerCase();
      for (const lastFour of lastFours) expect(text).not.toContain(lastFour.toLowerCase());
    }
  });
});
