import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  FranchiseAgreementSchema,
  GroupKpiCodeSchema,
  GroupKpiValueSchema,
  InheritedSettingSchema,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  SharedCatalogueKindSchema,
  SharedCatalogueStatusSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import {
  CATALOGUE_ADOPTIONS,
  COMPARISON_SUGGESTIONS,
  FRANCHISE_AGREEMENTS,
  GROUP_CATALOGUE_ITEMS,
  GROUP_KPI_VALUES,
  GROUP_SETTINGS,
  ROYALTY_STATEMENTS,
  SETTING_OVERRIDES,
} from "./group-console";
import { GROUP, INSTITUTION, TENANT } from "./ids";
import * as IDS from "./ids-stage7-group";
import { FEE_HEADS } from "./ops-fees";
import { CAMPUSES, GROUPS, INSTITUTIONS } from "./tenants";
import { GATE_STAFF } from "./visitors-gate";

const fixtureSets = [
  [SharedCatalogueItemSchema, GROUP_CATALOGUE_ITEMS, IDS.GROUP_CATALOGUE_ITEM],
  [CatalogueAdoptionSchema, CATALOGUE_ADOPTIONS, IDS.CATALOGUE_ADOPTION],
  [InheritedSettingSchema, GROUP_SETTINGS, IDS.GROUP_SETTING],
  [SettingOverrideSchema, SETTING_OVERRIDES, IDS.SETTING_OVERRIDE],
  [FranchiseAgreementSchema, FRANCHISE_AGREEMENTS, IDS.FRANCHISE_AGREEMENT],
  [RoyaltyStatementSchema, ROYALTY_STATEMENTS, IDS.ROYALTY_STATEMENT],
] as const;

const tenantId = TENANT.riverside;
const groupId = GROUP.riverside;
const institutionId = INSTITUTION.riversideSchool;
const institution = INSTITUTIONS.find((row) => row.id === institutionId);
const campuses = CAMPUSES.filter((row) => row.institutionId === institutionId);

describe("Stage 7 M73 fixtures (NEX-667)", () => {
  it("parses every row with unique declared IDs and Riverside references", () => {
    expect(GROUPS).toMatchObject([{ id: groupId, tenantId }]);
    expect(institution).toMatchObject({ tenantId, groupId, locale: { currency: "GBP" } });
    expect(campuses).toHaveLength(2);
    const ids: string[] = [];
    for (const [schema, rows, declaredIds] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.tenantId).toBe(tenantId);
        if ("groupId" in row) expect(row.groupId).toBe(groupId);
        if ("institutionId" in row) expect(row.institutionId).toBe(institutionId);
        if ("currency" in row) expect(row.currency).toBe("GBP");
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declaredIds).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of COMPARISON_SUGGESTIONS) {
      expect(ComparisonSuggestionSchema.safeParse(row).error).toBeUndefined();
    }
    expect(COMPARISON_SUGGESTIONS).toHaveLength(0);
  });

  it("has a complete, aggregate-only KPI matrix and suppresses small cells", () => {
    const codes = [...GroupKpiCodeSchema.options].sort();
    const scopes = [
      { institutionId: null, campusId: null },
      { institutionId, campusId: null },
      ...campuses.map((campus) => ({ institutionId, campusId: campus.id })),
    ];
    expect(GROUP_KPI_VALUES).toHaveLength(scopes.length * codes.length);
    for (const scope of scopes) {
      const rows = GROUP_KPI_VALUES.filter(
        (row) => row.institutionId === scope.institutionId && row.campusId === scope.campusId,
      );
      expect(rows.map((row) => row.code).sort()).toEqual(codes);
    }
    expect(GROUP_KPI_VALUES.filter((row) => row.suppressed).length).toBeGreaterThanOrEqual(2);
    for (const row of GROUP_KPI_VALUES) {
      expect(GroupKpiValueSchema.safeParse(row).error).toBeUndefined();
      expect(Object.keys(row).sort()).toEqual(Object.keys(GroupKpiValueSchema.shape).sort());
      expect(row).toMatchObject({
        tenantId,
        groupId,
        periodFrom: "2026-09-01",
        periodTo: "2026-11-30",
        computedAt: "2026-12-01T09:00:00Z",
      });
      expect(row.value === null).toBe(row.suppressed);
      const unit =
        row.code === "fees_outstanding"
          ? "minor_units"
          : ["enrolment", "staff_count", "learner_staff_ratio"].includes(row.code)
            ? "count"
            : "bps";
      expect(row.unit).toBe(unit);
      expect(row.currency).toBe(unit === "minor_units" ? "GBP" : null);
    }
  });

  it("covers catalogue kinds, statuses and valid adoptions", () => {
    expect(new Set(GROUP_CATALOGUE_ITEMS.map((row) => row.kind))).toEqual(
      new Set(SharedCatalogueKindSchema.options),
    );
    expect(new Set(GROUP_CATALOGUE_ITEMS.map((row) => row.status))).toEqual(
      new Set(SharedCatalogueStatusSchema.options),
    );
    const feeItem = GROUP_CATALOGUE_ITEMS.find((row) => row.kind === "fee_heads");
    expect(FEE_HEADS.find((row) => row.id === feeItem?.sourceRefId)).toMatchObject({
      tenantId,
      institutionId,
    });
    expect(CATALOGUE_ADOPTIONS.map((row) => row.mode).sort()).toEqual(["copy", "inherit"]);
    for (const adoption of CATALOGUE_ADOPTIONS) {
      const item = GROUP_CATALOGUE_ITEMS.find((row) => row.id === adoption.itemId);
      expect(item).toMatchObject({ tenantId, groupId, status: "published" });
      expect(adoption.adoptedVersion).toBeLessThanOrEqual(item?.version ?? 0);
    }
  });

  it("overrides only default settings with Riverside staff and plain values", () => {
    expect(new Set(GROUP_SETTINGS.map((row) => row.key)).size).toBe(3);
    expect(new Set(GROUP_SETTINGS.map((row) => row.lock))).toEqual(new Set(["locked", "default"]));
    expect(SETTING_OVERRIDES).toHaveLength(1);
    for (const row of GROUP_SETTINGS) {
      expect([GATE_STAFF.rv, GATE_STAFF.rvLead]).toContain(row.updatedByStaffProfileId);
      expect(["number", "string", "boolean"]).toContain(typeof row.value);
    }
    for (const override of SETTING_OVERRIDES) {
      expect([GATE_STAFF.rv, GATE_STAFF.rvLead]).toContain(override.setByStaffProfileId);
      const setting = GROUP_SETTINGS.find((row) => row.key === override.key);
      expect(setting).toMatchObject({ tenantId, groupId, lock: "default" });
      expect(typeof override.value).toBe(typeof setting?.value);
      expect(override.value).not.toEqual(setting?.value);
    }
  });

  it("reconciles royalties to agreements and corrections to the original statement", () => {
    expect(FRANCHISE_AGREEMENTS).toMatchObject([
      { basis: "percent_of_fees", status: "ended", documentFileId: null },
      { basis: "fixed_monthly", status: "active", documentFileId: null },
    ]);
    expect(ROYALTY_STATEMENTS).toHaveLength(4);
    expect(new Set(ROYALTY_STATEMENTS.map((row) => row.status))).toEqual(
      new Set(["draft", "issued", "paid"]),
    );
    expect(ROYALTY_STATEMENTS.filter((row) => row.correctsStatementId !== null)).toHaveLength(1);
    for (const row of ROYALTY_STATEMENTS) {
      const agreement = FRANCHISE_AGREEMENTS.find((item) => item.id === row.agreementId);
      expect(agreement).toMatchObject({ tenantId, groupId, institutionId, currency: row.currency });
      const expected =
        agreement?.basis === "percent_of_fees"
          ? Math.floor((row.baseMinor * (agreement.rateBps ?? 0)) / 10_000)
          : agreement?.amountMinor;
      expect(row.royaltyMinor).toBe(expected);
      expect(row.providerReference).toBe(row.status === "paid" ? "pay_demo_rv_0001" : null);
      if (row.correctsStatementId !== null) {
        const original = ROYALTY_STATEMENTS.find((item) => item.id === row.correctsStatementId);
        expect(original).toMatchObject({
          agreementId: row.agreementId,
          institutionId,
          periodFrom: row.periodFrom,
          periodTo: row.periodTo,
          status: "issued",
        });
        expect(row.id).not.toBe(original?.id);
        expect(row.createdAt > (original?.createdAt ?? row.createdAt)).toBe(true);
      }
    }
  });

  it("contains no long digit strings, phone numbers or email addresses", () => {
    const serialized = JSON.stringify([
      ...fixtureSets.map(([, rows]) => rows),
      GROUP_KPI_VALUES,
      COMPARISON_SUGGESTIONS,
    ]);
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
