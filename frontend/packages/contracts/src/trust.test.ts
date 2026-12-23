import { describe, expect, it } from "vitest";
import {
  CertificationSchema,
  DataResidencyReportSchema,
  ServiceStatusSchema,
  overallState,
  StatusIncidentSchema,
  SubProcessorSchema,
} from "./trust";

const startedAt = "2026-12-21T10:00:00Z";
const generatedAt = "2026-12-21T11:00:00Z";
const component = { code: "api", nameKey: "m82.service.api", region: "in", status: "degraded" };
const service = {
  generatedAt,
  overall: "degraded",
  components: [
    component,
    { ...component, code: "web", nameKey: "m82.service.web", status: "operational" },
  ],
};
const first = { at: startedAt, status: "investigating", message: " Checking delays " };
const middle = { at: "2026-12-21T10:30:00Z", status: "monitoring", message: "Monitoring" };
const last = { at: generatedAt, status: "resolved", message: "Recovered" };
const incident = {
  id: "incident-1",
  title: "Slow responses",
  impact: "minor",
  componentCodes: ["api"],
  status: "resolved",
  startedAt,
  resolvedAt: generatedAt,
  updates: [first, middle, last],
};
const certified = {
  id: "cert-1",
  standard: "iso_27001",
  name: "ISO 27001",
  issuer: "Example auditor",
  status: "certified",
  validFrom: "2026-01-01",
  validUntil: "2027-01-01",
  reportFileId: "report-1",
  reportAccess: "nda",
};
const planned = {
  ...certified,
  standard: "soc2_type2",
  name: "SOC 2 Type II",
  status: "planned",
  validFrom: null,
  validUntil: null,
  reportFileId: null,
  reportAccess: "none",
};
const processor = {
  id: "processor-1",
  name: "Example storage",
  purpose: " Backup storage ",
  dataCategories: ["account", "logs"],
  countries: ["IN", "DE"],
  regions: ["in", "eu"],
  since: "2026-01-01",
  until: null,
};
const database = { kind: "database", region: "in", country: "IN", encryptedAtRest: true };
const backup = { ...database, kind: "backup" };
const remote = { ...backup, region: "eu", country: "DE" };
const report = {
  tenantId: "tenant-1",
  homeRegion: "in",
  generatedAt,
  stores: [database, backup],
  outsideHomeRegion: false,
  subProcessorIds: [processor.id],
  reportFileId: null,
};

describe("public service status", () => {
  it("accepts two components and rejects tenant fields and repeated codes", () => {
    expect(ServiceStatusSchema.parse(service)).toEqual(service);
    for (const change of [
      { tenantId: "tenant-1" },
      { components: [{ ...component, tenantName: "Example" }] },
      { components: [component, { ...component, region: "eu" }] },
      { components: [{ ...component, code: "API" }] },
      { components: [] },
    ]) {
      expect(ServiceStatusSchema.safeParse({ ...service, ...change }).success).toBe(false);
    }
  });

  it("takes the worst part's state as the overall state", () => {
    const parts = (...states: Parameters<typeof overallState>[0][number]["status"][]) =>
      overallState(states.map((status) => ({ status })));
    expect(parts("operational", "operational")).toBe("operational");
    expect(parts("maintenance", "degraded", "operational")).toBe("degraded");
    expect(parts("partial_outage", "major_outage", "maintenance")).toBe("major_outage");
  });

  it("accepts resolved and open incidents, including simultaneous updates", () => {
    expect(StatusIncidentSchema.parse(incident).updates[0]?.message).toBe("Checking delays");
    const open = { ...incident, status: "investigating", resolvedAt: null, updates: [first] };
    expect(StatusIncidentSchema.safeParse(open).success).toBe(true);
    expect(StatusIncidentSchema.safeParse({ ...open, resolvedAt: generatedAt }).success).toBe(
      false,
    );
    const updates = [first, { ...middle, at: startedAt }, last];
    expect(StatusIncidentSchema.safeParse({ ...incident, updates }).success).toBe(true);
  });

  it.each([
    { tenantId: "tenant-1" },
    { componentCodes: ["api", "api"] },
    { resolvedAt: null },
    { resolvedAt: "2026-12-21T09:59:59Z" },
    { updates: [middle, first, last] },
    { updates: [first, middle] },
    { updates: [{ ...last, person: "extra" }] },
    { updates: [{ ...last, message: " " }] },
    { updates: [] },
  ])("rejects inconsistent or private incident data %j", (change) => {
    expect(StatusIncidentSchema.safeParse({ ...incident, ...change }).success).toBe(false);
  });
});

describe("certifications and sub-processors", () => {
  it("checks validity dates and report availability independently", () => {
    expect(CertificationSchema.parse(certified)).toEqual(certified);
    expect(CertificationSchema.parse(planned)).toEqual(planned);
    for (const invalid of [
      { ...certified, validUntil: null },
      { ...certified, validFrom: null },
      { ...certified, validUntil: certified.validFrom },
      { ...certified, status: "expired" },
      { ...certified, reportAccess: "none" },
      { ...planned, reportAccess: "public" },
      { ...planned, validFrom: certified.validFrom, validUntil: certified.validUntil },
      { ...planned, validUntil: certified.validUntil },
    ]) {
      expect(CertificationSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("checks processor dates and unique disclosures", () => {
    expect(SubProcessorSchema.parse(processor).purpose).toBe("Backup storage");
    for (const change of [
      { until: "2025-12-31" },
      { until: processor.since },
      { countries: ["IN", "IN"] },
      { regions: ["eu", "eu"] },
      { dataCategories: ["logs", "logs"] },
    ]) {
      expect(SubProcessorSchema.safeParse({ ...processor, ...change }).success).toBe(false);
    }
  });
});

describe("tenant residency", () => {
  it("accepts local stores and distinguishes backups in different regions", () => {
    expect(DataResidencyReportSchema.parse(report)).toEqual(report);
    const crossRegion = { ...report, stores: [...report.stores, remote], outsideHomeRegion: true };
    expect(DataResidencyReportSchema.parse(crossRegion)).toEqual(crossRegion);
  });

  it.each([
    { stores: [{ ...database, encryptedAtRest: false }] },
    { stores: [database, remote] },
    { outsideHomeRegion: true },
    { stores: [database, database] },
    { subProcessorIds: [processor.id, processor.id] },
    { tenantId: "" },
  ])("rejects invalid residency data %j", (change) => {
    expect(DataResidencyReportSchema.safeParse({ ...report, ...change }).success).toBe(false);
  });
});
