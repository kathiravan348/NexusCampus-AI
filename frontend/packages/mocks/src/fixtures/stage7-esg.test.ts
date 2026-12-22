import { describe, expect, it } from "vitest";
import {
  EsgActivitySchema,
  EsgCarbonReportSchema,
  EsgCategorySchema,
  EsgEmissionFactorSchema,
  EsgReportDraftSuggestionSchema,
  EsgResourceRecordSchema,
} from "../../../contracts/src/esg";
import { TENANT } from "./ids";
import {
  ESG_FX_DRAFT,
  ESG_FX_FACTOR,
  ESG_FX_RECORD,
  ESG_FX_REPORT,
  esgFxFactorId,
} from "./ids-stage7-esg";
import { ROOMS } from "./ops-timetable";
import { ROLE_PROFILES } from "./role-profiles";
import { IOT_METERS } from "./smart-campus";
import { STAGE7_ENTITLEMENTS } from "./stage7-access";
import { ESG_FX_DRAFTS, ESG_FX_FACTORS, ESG_FX_RECORDS, ESG_FX_REPORTS } from "./sustainability";
import { INSTITUTIONS } from "./tenants";

const factorIds = [
  ...EsgActivitySchema.options.map(esgFxFactorId),
  ...Object.values(ESG_FX_FACTOR),
];
const sets = [
  [EsgResourceRecordSchema, ESG_FX_RECORDS, Object.values(ESG_FX_RECORD)],
  [EsgEmissionFactorSchema, ESG_FX_FACTORS, factorIds],
  [EsgCarbonReportSchema, ESG_FX_REPORTS, Object.values(ESG_FX_REPORT)],
  [EsgReportDraftSuggestionSchema, ESG_FX_DRAFTS, Object.values(ESG_FX_DRAFT)],
] as const;
const all = sets.map(([, rows]) => rows);
const reportOf = (id: string) => ESG_FX_REPORTS.find((row) => row.id === id)!;
const covered = (values: readonly string[]) => [...new Set(values)].sort();

/** The factor in force on a day: the tenant's own first, then the platform's. */
function factorOn(tenantId: string, activity: string, day: string) {
  const valid = ESG_FX_FACTORS.filter(
    (row) =>
      row.activity === activity &&
      row.validFrom <= day &&
      (row.validTo === null || day <= row.validTo),
  );
  return (
    valid.find((row) => row.tenantId === tenantId) ?? valid.find((row) => row.tenantId === null)!
  );
}
function keys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value) ? [] : Object.keys(value);
  return [...own, ...Object.values(value).flatMap(keys)];
}

describe("M81 sustainability fixtures", () => {
  it("parses every row and uses unique declared ids", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual([...declared].sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("stays in entitled tenants, with their own institutions, meters, rooms and staff", () => {
    const staff: [string, string | null][] = [];
    for (const row of [...ESG_FX_RECORDS, ...ESG_FX_REPORTS, ...ESG_FX_DRAFTS]) {
      expect([TENANT.riverside, TENANT.northbridge]).toContain(row.tenantId);
      const entitled = STAGE7_ENTITLEMENTS.some(
        (item) => item.tenantId === row.tenantId && item.moduleId === "M81" && item.enabled,
      );
      expect(entitled, row.id).toBe(true);
      if ("institutionId" in row) {
        const institution = INSTITUTIONS.find((item) => item.id === row.institutionId);
        expect(institution?.tenantId, row.id).toBe(row.tenantId);
      }
      if ("recordedByStaffProfileId" in row) {
        staff.push([row.tenantId, row.recordedByStaffProfileId]);
        const meter = IOT_METERS.find((item) => item.id === row.meterId);
        if (row.meterId !== null) expect(meter?.tenantId, row.id).toBe(row.tenantId);
        const room = ROOMS.find((item) => item.id === row.facilityId);
        if (row.facilityId !== null) expect(room?.tenantId, row.id).toBe(row.tenantId);
      }
      if ("approvedByStaffProfileId" in row)
        staff.push([row.tenantId, row.approvedByStaffProfileId]);
      if ("decidedByStaffProfileId" in row) staff.push([row.tenantId, row.decidedByStaffProfileId]);
    }
    for (const [tenantId, id] of staff) {
      if (id === null) continue;
      const profile = ROLE_PROFILES.find((item) => item.id === id);
      expect([profile?.tenantId, profile?.kind], id).toEqual([tenantId, "staff"]);
    }
    expect(ESG_FX_RECORDS.filter((row) => row.facilityId !== null)).toHaveLength(1);
  });

  it("has one factor per activity and scope on any day", () => {
    for (const one of ESG_FX_FACTORS) {
      expect(one.sourceLabel, one.id).toBe("Demo factor — not for reporting");
      const overlapping = ESG_FX_FACTORS.filter(
        (row) =>
          row.activity === one.activity &&
          row.tenantId === one.tenantId &&
          row.validFrom <= (one.validTo ?? "9999-12-31") &&
          one.validFrom <= (row.validTo ?? "9999-12-31"),
      );
      expect(
        overlapping.map((row) => row.id),
        one.id,
      ).toEqual([one.id]);
    }
  });

  it("recomputes the October reports from the records and factors", () => {
    const october = ESG_FX_REPORTS.filter((row) => row.periodStart === "2026-10-01");
    expect(october).toHaveLength(2);
    for (const report of october) {
      const records = ESG_FX_RECORDS.filter((row) => row.tenantId === report.tenantId);
      expect(covered(report.lines.map((line) => line.activity))).toEqual(
        covered(records.map((row) => row.activity)),
      );
      for (const line of report.lines) {
        const quantity = records
          .filter((row) => row.activity === line.activity)
          .reduce((sum, row) => sum + row.quantity, 0);
        const factor = factorOn(report.tenantId, line.activity, report.periodStart);
        expect([line.quantity, line.factorId]).toEqual([quantity, factor.id]);
        expect(line.kgCo2e).toBeCloseTo(quantity * factor.kgCo2ePerUnit, 2);
      }
    }
    expect(october.map((row) => row.totalKgCo2e)).toEqual([8177, 42_013.25]);
    const electricity = reportOf(ESG_FX_REPORT.rvOctober).lines[0];
    expect(electricity?.factorId).toBe(ESG_FX_FACTOR.rvElectricity);
  });

  it("keeps a draft's decision apart from the report's approval", () => {
    for (const draft of ESG_FX_DRAFTS) {
      const report = reportOf(draft.reportId);
      expect(report.tenantId, draft.id).toBe(draft.tenantId);
      expect(report.narrative === draft.proposedNarrative, draft.id).toBe(
        draft.decision === "accepted",
      );
      if (draft.decidedAt === null) continue;
      expect(report.approvedAt, draft.id).not.toBe(draft.decidedAt);
      expect(report.approvedByStaffProfileId, draft.id).not.toBe(draft.decidedByStaffProfileId);
    }
    const pending = ESG_FX_DRAFTS.find((row) => row.decision === "pending")!;
    const home = INSTITUTIONS.find((row) => row.tenantId === pending.tenantId)!;
    expect(pending.locale).toBe(home.locale.defaultLocale);
    expect(pending.proposedNarrative).toMatch(/[\u0900-\u097f]/);
  });

  it("covers every category, source, report status and decision", () => {
    expect(covered(ESG_FX_RECORDS.map((row) => row.category))).toEqual(
      covered(EsgCategorySchema.options),
    );
    expect(covered(ESG_FX_RECORDS.map((row) => row.source))).toEqual(["import", "manual", "meter"]);
    expect(covered(ESG_FX_REPORTS.map((row) => row.status))).toEqual([
      "approved",
      "draft",
      "withdrawn",
    ]);
    expect(covered(ESG_FX_DRAFTS.map((row) => row.decision))).toEqual([
      "accepted",
      "dismissed",
      "pending",
    ]);
  });

  it("holds totals only, never a person, route or contact", () => {
    for (const key of keys(all)) {
      expect(key).not.toMatch(/(personId|learnerId|route|location|email|phone)$/i);
    }
    expect(JSON.stringify(all)).not.toMatch(/@/);
  });
});
