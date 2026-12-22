import {
  CertificationSchema,
  DataResidencyReportSchema,
  ServiceStatusSchema,
  StatusIncidentSchema,
  SubProcessorSchema,
} from "../../../contracts/src/trust";
import { describe, expect, it } from "vitest";
import { TENANT } from "./ids";
import { TRUST_CERT, TRUST_INCIDENT, TRUST_SUBPROCESSOR } from "./ids-stage7-trust";
import { INSTITUTIONS } from "./tenants";
import {
  TRUST_CERTIFICATIONS,
  TRUST_INCIDENTS,
  TRUST_RESIDENCY_REPORTS,
  TRUST_STATUS,
  TRUST_SUBPROCESSORS,
} from "./trust-centre";

const sets = [
  [StatusIncidentSchema, TRUST_INCIDENTS, TRUST_INCIDENT],
  [CertificationSchema, TRUST_CERTIFICATIONS, TRUST_CERT],
  [SubProcessorSchema, TRUST_SUBPROCESSORS, TRUST_SUBPROCESSOR],
] as const;

describe("M82 trust centre fixtures", () => {
  it("parses all rows and uses unique declared identifiers", () => {
    expect(ServiceStatusSchema.safeParse(TRUST_STATUS).error).toBeUndefined();
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
    for (const report of TRUST_RESIDENCY_REPORTS) {
      expect(DataResidencyReportSchema.safeParse(report).error, report.tenantId).toBeUndefined();
    }
  });

  it("reports the worst component state and links incidents to existing components", () => {
    const { components, overall } = TRUST_STATUS;
    expect(components.length).toBeGreaterThanOrEqual(6);
    expect(components.length).toBeLessThanOrEqual(8);
    expect(new Set(components.map((row) => row.region))).toEqual(
      new Set(["in", "eu", "us", "apac"]),
    );
    const severity = ["operational", "maintenance", "degraded", "partial_outage", "major_outage"];
    expect(overall).toBe(
      severity[Math.max(...components.map((row) => severity.indexOf(row.status)))],
    );
    expect(overall).toBe("degraded");
    const degraded = components.filter((row) => row.status === "degraded");
    expect(degraded).toHaveLength(1);
    expect(components.filter((row) => row.status === "operational")).toHaveLength(
      components.length - 1,
    );
    for (const incident of TRUST_INCIDENTS) {
      for (const code of incident.componentCodes) {
        expect(components.map((row) => row.code)).toContain(code);
      }
    }
    expect(TRUST_INCIDENTS).toHaveLength(3);
    const major = TRUST_INCIDENTS.find((row) => row.impact === "major");
    expect(major?.status).toBe("resolved");
    expect(major?.updates).toHaveLength(3);
    const open = TRUST_INCIDENTS.find((row) => row.status === "monitoring");
    expect(open?.componentCodes).toEqual(degraded.map((row) => row.code));
    expect(open?.updates).toHaveLength(2);
    expect(TRUST_INCIDENTS.find((row) => row.impact === "maintenance")?.status).toBe("resolved");
  });

  it("covers the certification states and limits evidence to opaque file ids", () => {
    expect(
      TRUST_CERTIFICATIONS.map(({ standard, status, reportAccess }) => [
        standard,
        status,
        reportAccess,
      ]),
    ).toEqual([
      ["iso_27001", "certified", "nda"],
      ["dpdp", "certified", "public"],
      ["soc2_type2", "in_progress", "none"],
      ["iso_27701", "planned", "none"],
      ["gdpr", "expired", "none"],
    ]);
    for (const row of TRUST_CERTIFICATIONS) {
      if (row.reportFileId !== null) expect(row.reportFileId).toMatch(/^fil-m82-[a-z0-9-]+$/);
    }
  });

  it("has four neutral sub-processors with purpose-specific data categories", () => {
    expect(TRUST_SUBPROCESSORS).toHaveLength(4);
    for (const row of TRUST_SUBPROCESSORS) {
      expect(row.name).toMatch(/^Demo /);
      if (row.dataCategories.includes("learner_record")) {
        expect(row.id).toBe(TRUST_SUBPROCESSOR.hosting);
      }
      if (row.dataCategories.includes("billing")) expect(row.id).toBe(TRUST_SUBPROCESSOR.payments);
    }
    expect(
      TRUST_SUBPROCESSORS.find((row) => row.id === TRUST_SUBPROCESSOR.payments)?.dataCategories,
    ).toEqual(["billing"]);
    expect(TRUST_SUBPROCESSORS.filter((row) => row.until !== null)).toHaveLength(1);
  });

  it("has one encrypted residency report per tenant with only Riverside's backup abroad", () => {
    expect(TRUST_RESIDENCY_REPORTS.map((row) => row.tenantId).sort()).toEqual(
      Object.values(TENANT).sort(),
    );
    const countries = new Map([
      ["in", "IN"],
      ["eu", "DE"],
      ["us", "US"],
      ["apac", "SG"],
    ]);
    for (const report of TRUST_RESIDENCY_REPORTS) {
      expect(report.homeRegion).toBe(
        INSTITUTIONS.find((row) => row.tenantId === report.tenantId)?.region,
      );
      expect(report.stores.length).toBeGreaterThanOrEqual(4);
      expect(report.stores.length).toBeLessThanOrEqual(6);
      expect(report.stores.map((store) => store.kind)).toEqual(
        expect.arrayContaining(["database", "object_storage", "backup", "logs"]),
      );
      const riverside = report.tenantId === TENANT.riverside;
      expect(report.outsideHomeRegion).toBe(riverside);
      expect(report.reportFileId).toBe(riverside ? "fil-m82-residency-rv" : null);
      expect(report.stores.filter((store) => store.region !== report.homeRegion)).toEqual(
        riverside ? [{ kind: "backup", region: "us", country: "US", encryptedAtRest: true }] : [],
      );
      for (const store of report.stores) {
        expect(store.encryptedAtRest).toBe(true);
        expect(store.country).toBe(countries.get(store.region));
      }
      for (const id of report.subProcessorIds) {
        expect(TRUST_SUBPROCESSORS.map((row) => row.id)).toContain(id);
      }
    }
  });

  it("contains no sensitive content, long digit strings, contacts or URLs", () => {
    const serialized = JSON.stringify([
      TRUST_STATUS,
      ...sets.map(([, rows]) => rows),
      TRUST_RESIDENCY_REPORTS,
    ]);
    expect(serialized).not.toMatch(/health|medical|safeguard|allerg/i);
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    expect(serialized).not.toMatch(/https?:\/\//i);
  });
});
