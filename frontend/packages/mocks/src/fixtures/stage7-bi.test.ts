import {
  DashboardSchema,
  DatasetSchema,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportRunSchema,
  ReportScheduleSchema,
  type NlReportDraft,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import {
  BI_DASHBOARDS,
  BI_DATASETS,
  BI_NL_REPORT_DRAFTS,
  BI_REPORT_DEFINITIONS,
  BI_REPORT_RUNS,
  BI_REPORT_SCHEDULES,
} from "./bi-reports";
import { biRows } from "./bi-rows";
import { roleId, TENANT } from "./ids";
import {
  BI_DASHBOARD,
  BI_NL_DRAFT,
  BI_REPORT,
  BI_RUN,
  BI_SCHEDULE,
  BI_TILE,
} from "./ids-stage7-bi";
import { GATE_STAFF } from "./visitors-gate";

const sets = [
  [ReportDefinitionSchema, BI_REPORT_DEFINITIONS, BI_REPORT],
  [ReportRunSchema, BI_REPORT_RUNS, BI_RUN],
  [ReportScheduleSchema, BI_REPORT_SCHEDULES, BI_SCHEDULE],
  [DashboardSchema, BI_DASHBOARDS, BI_DASHBOARD],
  [NlReportDraftSchema, BI_NL_REPORT_DRAFTS, BI_NL_DRAFT],
] as const;

const staffByTenant = {
  [TENANT.littleSteps]: [GATE_STAFF.ls],
  [TENANT.riverside]: [GATE_STAFF.rv, GATE_STAFF.rvLead],
  [TENANT.northbridge]: [GATE_STAFF.nb],
  [TENANT.apex]: [GATE_STAFF.ax],
  [TENANT.harmony]: [GATE_STAFF.hm],
};

function checkStaff(tenantId: string, staffId: string) {
  const staff = staffByTenant[tenantId as keyof typeof staffByTenant];
  expect(staff).toBeDefined();
  expect(staff).toContain(staffId);
}

function checkReport(tenantId: string, reportId: string) {
  expect(BI_REPORT_DEFINITIONS.find((row) => row.id === reportId)).toMatchObject({ tenantId });
}

function checkFields(datasetCode: string, report: NlReportDraft["draft"], publicOnly = false) {
  const dataset = BI_DATASETS.find((row) => row.code === datasetCode);
  expect(dataset).toBeDefined();
  const fields = dataset?.fields.filter((field) => !publicOnly || field.sensitivity === "public");
  const referenced = [
    ...report.columns,
    ...report.groupBy,
    ...report.filters.map((filter) => filter.field),
    ...report.aggregates.map((aggregate) => aggregate.field),
    ...report.sort.map((sort) => sort.field),
  ];
  for (const key of referenced) expect(fields?.map((field) => field.key)).toContain(key);
  for (const key of report.groupBy) expect(report.columns).toContain(key);
}

describe("Stage 7 M74 fixtures (NEX-745)", () => {
  it("parses all rows with unique declared IDs and known tenants", () => {
    const ids: string[] = [];
    const tiles = BI_DASHBOARDS.flatMap((row) => row.tiles);
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(Object.values(TENANT)).toContain(row.tenantId);
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(tiles.map((tile) => tile.id).sort()).toEqual(Object.values(BI_TILE).sort());
    ids.push(...tiles.map((tile) => tile.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("provides the global catalogue with the required permissions and sensitivity", () => {
    for (const { code, fields } of BI_DATASETS) {
      const row = biRows(TENANT.riverside, code)[0]!;
      expect(Object.keys(row).sort(), code).toEqual(fields.map((field) => field.key).sort());
    }
    expect(
      BI_DATASETS.map(({ code, moduleId, permission }) => [code, moduleId, permission]),
    ).toEqual([
      ["attendance_daily", "M17", "m17.attendance.read"],
      ["fee_collections", "M18", "m18.fees.read"],
      ["enrolment_summary", "M17", "m17.attendance.read"],
      ["staff_attendance", "M49", "m49.attendance.read"],
      ["assessment_marks", "M20", "m20.marks.read"],
      ["exam_seats", "M21", "m21.exams.read"],
      ["admissions", "M12", "m12.admissions.read"],
      ["transport_trips", "M52", "m52.transport.manage"],
      ["library_loans", "M39", "m39.circulation.manage"],
    ]);
    const fields = BI_DATASETS.flatMap((row) => row.fields);
    expect(fields.filter((field) => field.sensitivity === "public").length).toBeGreaterThan(
      fields.length / 2,
    );
    expect(fields.find((field) => field.key === "learnerDisplayName")?.sensitivity).toBe(
      "personal",
    );
    expect(fields.find((field) => field.key === "feesOutstandingMinor")?.sensitivity).toBe(
      "restricted",
    );
    for (const row of BI_DATASETS) {
      expect(DatasetSchema.safeParse(row).error).toBeUndefined();
      expect(row.fields.length).toBeGreaterThanOrEqual(4);
      expect(row.fields.length).toBeLessThanOrEqual(8);
      for (const field of row.fields) {
        expect(field.labelKey).toBe(`m74.field.${field.key}`);
        expect(field.key).not.toMatch(/health|medical|safeguard|sen|allerg/i);
        expect(field.labelKey).not.toMatch(/health|medical|safeguard|sen|allerg/i);
      }
    }
  });

  it("has two valid reports and one dashboard per tenant, with local references", () => {
    for (const tenantId of Object.values(TENANT)) {
      const reports = BI_REPORT_DEFINITIONS.filter((row) => row.tenantId === tenantId);
      expect(reports.map((row) => row.visibility).sort()).toEqual(["private", "shared"]);
      for (const row of reports) {
        checkStaff(tenantId, row.ownerStaffProfileId);
        expect(row.sharedRoleIds).toEqual(
          row.visibility === "shared" ? [roleId(tenantId, "admin")] : [],
        );
        checkFields(row.datasetCode, row);
      }
      const dashboards = BI_DASHBOARDS.filter((row) => row.tenantId === tenantId);
      expect(dashboards).toHaveLength(1);
      for (const row of dashboards) {
        checkStaff(tenantId, row.ownerStaffProfileId);
        expect(row.sharedRoleIds).toEqual(
          row.visibility === "shared" ? [roleId(tenantId, "admin")] : [],
        );
        expect(row.tiles.length).toBeGreaterThanOrEqual(2);
        expect(row.tiles.length).toBeLessThanOrEqual(4);
        for (const tile of row.tiles) {
          checkReport(tenantId, tile.reportId);
          expect(tile.x + tile.w).toBeLessThanOrEqual(12);
        }
        expect(row.embed).toEqual(
          tenantId === TENANT.riverside
            ? { enabled: true, allowedOrigins: ["https://riverside.example"] }
            : { enabled: false, allowedOrigins: [] },
        );
      }
    }
  });

  it("covers run states and formats with tenant-local reports and requesters", () => {
    const riverside = BI_REPORT_RUNS.filter((row) => row.tenantId === TENANT.riverside);
    expect(new Set(riverside.map((row) => row.status))).toEqual(
      new Set(ReportRunSchema.shape.status.options),
    );
    expect(new Set(riverside.map((row) => row.format))).toEqual(
      new Set(ReportRunSchema.shape.format.options),
    );
    expect(
      riverside.some((row) => row.status === "succeeded" && row.fileId?.startsWith("fil-m74-rv-")),
    ).toBe(true);
    for (const tenantId of Object.values(TENANT).filter((id) => id !== TENANT.riverside)) {
      expect(BI_REPORT_RUNS.filter((row) => row.tenantId === tenantId)).toMatchObject([
        { status: "succeeded", format: "screen", fileId: null },
      ]);
    }
    for (const row of BI_REPORT_RUNS) {
      checkStaff(row.tenantId, row.requestedByStaffProfileId);
      checkReport(row.tenantId, row.reportId);
    }
  });

  it("schedules only local staff recipients in the tenant time zone", () => {
    expect(
      BI_REPORT_SCHEDULES.some((row) => row.frequency === "weekly" && row.weekday !== null),
    ).toBe(true);
    expect(
      BI_REPORT_SCHEDULES.some((row) => row.frequency === "monthly" && row.dayOfMonth !== null),
    ).toBe(true);
    expect(BI_REPORT_SCHEDULES.some((row) => !row.active && row.nextRunAt === null)).toBe(true);
    for (const row of BI_REPORT_SCHEDULES) {
      checkReport(row.tenantId, row.reportId);
      checkStaff(row.tenantId, row.createdByStaffProfileId);
      for (const recipient of row.recipientStaffProfileIds) checkStaff(row.tenantId, recipient);
      expect(row.timeZone).toBe(
        row.tenantId === TENANT.riverside ? "Europe/London" : "Asia/Kolkata",
      );
    }
  });

  it("proposes public fields only and records human decisions", () => {
    expect(BI_NL_REPORT_DRAFTS.map((row) => row.decision).sort()).toEqual([
      "accepted",
      "pending",
      "rejected",
    ]);
    for (const row of BI_NL_REPORT_DRAFTS) {
      expect(row.tenantId).toBe(TENANT.riverside);
      checkStaff(row.tenantId, row.askedByStaffProfileId);
      if (row.decidedByStaffProfileId !== null)
        checkStaff(row.tenantId, row.decidedByStaffProfileId);
      expect(row.reasons.length).toBeGreaterThanOrEqual(1);
      expect(row.reasons.length).toBeLessThanOrEqual(3);
      checkFields(row.datasetCode, row.draft, true);
    }
  });

  it("contains no long digit strings, phone numbers or email addresses", () => {
    const serialized = JSON.stringify([BI_DATASETS, ...sets.map(([, rows]) => rows)]);
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
