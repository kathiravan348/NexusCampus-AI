import { describe, expect, it } from "vitest";
import {
  DashboardSchema,
  DashboardTileSchema,
  DatasetSchema,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportFilterSchema,
  ReportRunSchema,
  ReportScheduleSchema,
} from "./bi";

const createdAt = "2026-12-21T10:00:00Z";
const updatedAt = "2026-12-21T11:00:00Z";
const record = { id: "record-1", tenantId: "tenant-1", createdAt };
const dataset = {
  code: "fee_summary",
  moduleId: "M20",
  name: "Fee summary",
  fields: [
    { key: "className", labelKey: "m74.field.className", type: "string", sensitivity: "public" },
    { key: "learnerName", labelKey: "m74.field.learner", type: "string", sensitivity: "personal" },
    { key: "amount", labelKey: "m74.field.amount", type: "minor_units", sensitivity: "restricted" },
  ],
  permission: "fees.read",
};
const reportFields = {
  columns: ["className", "amount"],
  filters: [],
  groupBy: ["className"],
  aggregates: [{ field: "amount", fn: "sum" }],
  sort: [{ field: "amount", direction: "desc" }],
};
const sharing = { visibility: "private", sharedRoleIds: [], updatedAt };
const report = {
  ...record,
  ...sharing,
  ownerStaffProfileId: "staff-1",
  name: "Class totals",
  datasetCode: dataset.code,
  ...reportFields,
};
const queued = {
  ...record,
  reportId: report.id,
  requestedByStaffProfileId: "staff-1",
  status: "queued",
  format: "csv",
  rowCount: null,
  fileId: null,
  errorCode: null,
  startedAt: null,
  finishedAt: null,
};
const succeeded = {
  ...queued,
  status: "succeeded",
  rowCount: 12,
  fileId: "export-1.csv",
  startedAt: createdAt,
  finishedAt: updatedAt,
};
const failed = {
  ...queued,
  status: "failed",
  errorCode: "query_failed",
  startedAt: createdAt,
  finishedAt: updatedAt,
};
const weekly = {
  ...record,
  reportId: report.id,
  frequency: "weekly",
  weekday: 1,
  dayOfMonth: null,
  timeOfDay: "09:30",
  timeZone: "Asia/Kolkata",
  recipientStaffProfileIds: ["staff-1", "staff-2"],
  format: "xlsx",
  active: true,
  nextRunAt: updatedAt,
  createdByStaffProfileId: "staff-1",
};
const monthly = { ...weekly, frequency: "monthly", weekday: null, dayOfMonth: 28 };
const tile = { id: "tile-1", reportId: report.id, chart: "bar", x: 0, y: 0, w: 6, h: 2 };
const dashboard = {
  ...record,
  ...sharing,
  ownerStaffProfileId: "staff-1",
  name: "Fee dashboard",
  tiles: [tile, { ...tile, id: "tile-2", x: 6, chart: "table" }],
  embed: { enabled: true, allowedOrigins: ["https://reports.example.org"] },
};
const pending = {
  ...record,
  askedByStaffProfileId: "staff-1",
  question: "Show classes by learner count",
  datasetCode: dataset.code,
  draft: {
    ...reportFields,
    columns: ["className"],
    aggregates: [{ field: "className", fn: "count" }],
    sort: [],
  },
  reasons: ["Group counts by class"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
};
const edited = {
  ...pending,
  decision: "edited",
  decidedByStaffProfileId: "staff-1",
  decidedAt: updatedAt,
};

describe("DatasetSchema", () => {
  it("accepts a dataset containing a personal field", () => {
    expect(DatasetSchema.parse(dataset)).toEqual(dataset);
  });
  it.each([
    { ...dataset, extra: true },
    { ...dataset, fields: [dataset.fields[0], dataset.fields[0]] },
    { ...dataset, fields: [{ ...dataset.fields[0], sensitivity: "sealed" }] },
    { ...dataset, fields: [{ ...dataset.fields[0], extra: true }] },
  ])("rejects invalid dataset %#", (input) => {
    expect(DatasetSchema.safeParse(input).success).toBe(false);
  });
});

describe("ReportDefinitionSchema", () => {
  it("accepts a private grouped report with a sum", () => {
    expect(ReportDefinitionSchema.parse(report)).toEqual(report);
  });
  it("accepts a shared report with in and between filters", () => {
    const shared = {
      ...report,
      visibility: "shared",
      sharedRoleIds: ["role-1"],
      filters: [
        { field: "className", op: "in", value: ["A", "B"] },
        { field: "amount", op: "between", value: [100, 200] },
      ],
    };
    expect(ReportDefinitionSchema.parse(shared)).toEqual(shared);
  });
  it.each([
    { ...report, groupBy: ["learnerName"] },
    { ...report, columns: ["className", "className"] },
    { ...report, visibility: "shared" },
    { ...report, sharedRoleIds: ["role-1"] },
    { ...report, updatedAt: "2026-12-20T10:00:00Z" },
    { ...report, sort: [{ field: "amount", direction: "asc", extra: true }] },
  ])("rejects invalid report %#", (input) => {
    expect(ReportDefinitionSchema.safeParse(input).success).toBe(false);
  });
});

describe("ReportFilterSchema", () => {
  it.each([
    { field: "amount", op: "is_null", value: null },
    { field: "amount", op: "gte", value: 0 },
  ])("accepts filter %#", (input) => {
    expect(ReportFilterSchema.parse(input)).toEqual(input);
  });
  it.each([
    { op: "in", value: 1 },
    { op: "in", value: [] },
    { op: "in", value: Array(51).fill(1) },
    { op: "between", value: [1, 2, 3] },
    { op: "is_null", value: 1 },
    { op: "eq", value: null },
    { op: "eq", value: [1] },
  ])("rejects invalid filter %#", (input) => {
    expect(ReportFilterSchema.safeParse({ field: "amount", ...input }).success).toBe(false);
  });
});

describe("ReportRunSchema", () => {
  it.each([
    queued,
    succeeded,
    failed,
    { ...queued, status: "running", startedAt: createdAt },
    { ...succeeded, format: "screen", fileId: null, rowCount: 0 },
  ])("accepts run %#", (input) => {
    expect(ReportRunSchema.parse(input)).toEqual(input);
  });
  it.each([
    { ...succeeded, rowCount: null },
    { ...succeeded, fileId: null },
    { ...succeeded, fileId: "https://example.org/export.csv" },
    { ...succeeded, format: "screen" },
    { ...failed, errorCode: null },
    { ...failed, rowCount: 1 },
    { ...queued, startedAt: createdAt },
    { ...queued, finishedAt: updatedAt },
    { ...succeeded, finishedAt: "2026-12-20T10:00:00Z" },
  ])("rejects invalid run %#", (input) => {
    expect(ReportRunSchema.safeParse(input).success).toBe(false);
  });
});

describe("ReportScheduleSchema", () => {
  it.each([weekly, monthly, { ...weekly, frequency: "daily", weekday: null }])(
    "accepts schedule %#",
    (input) => {
      expect(ReportScheduleSchema.parse(input)).toEqual(input);
    },
  );
  it.each([
    { ...weekly, weekday: null },
    { ...monthly, dayOfMonth: 31 },
    { ...weekly, dayOfMonth: 1 },
    { ...weekly, timeOfDay: "24:00" },
    { ...weekly, recipientStaffProfileIds: ["staff-1", "staff-1"] },
    { ...weekly, nextRunAt: null },
    { ...weekly, active: false },
  ])("rejects invalid schedule %#", (input) => {
    expect(ReportScheduleSchema.safeParse(input).success).toBe(false);
  });
});

describe("DashboardSchema", () => {
  it("accepts two tiles and an enabled embed", () => {
    expect(DashboardSchema.parse(dashboard)).toEqual(dashboard);
  });
  it.each([
    { enabled: true, allowedOrigins: ["http://example.org"] },
    { enabled: true, allowedOrigins: ["https://example.org/path"] },
    { enabled: true, allowedOrigins: ["https://example.org?x=1"] },
    { enabled: true, allowedOrigins: ["https://user@example.org"] },
    { enabled: true, allowedOrigins: [] },
    { enabled: false, allowedOrigins: ["https://example.org"] },
  ])("rejects invalid embedding %#", (embed) => {
    expect(DashboardSchema.safeParse({ ...dashboard, embed }).success).toBe(false);
  });
  it("rejects overflowing tiles, duplicate ids and invalid sharing or timestamps", () => {
    expect(DashboardTileSchema.safeParse({ ...tile, x: 10, w: 4 }).success).toBe(false);
    expect(DashboardSchema.safeParse({ ...dashboard, tiles: [tile, tile] }).success).toBe(false);
    expect(DashboardSchema.safeParse({ ...dashboard, visibility: "shared" }).success).toBe(false);
    expect(
      DashboardSchema.safeParse({ ...dashboard, createdAt: "2027-01-01T00:00:00Z" }).success,
    ).toBe(false);
  });
});

describe("NlReportDraftSchema", () => {
  it.each([pending, edited])("accepts draft %#", (input) => {
    expect(NlReportDraftSchema.parse(input)).toEqual(input);
  });
  it.each([
    { ...edited, decidedAt: null },
    { ...edited, decidedByStaffProfileId: null },
    { ...pending, decidedAt: updatedAt },
    { ...pending, draft: { ...pending.draft, groupBy: ["amount"] } },
    { ...pending, draft: { ...pending.draft, extra: true } },
  ])("rejects invalid draft %#", (input) => {
    expect(NlReportDraftSchema.safeParse(input).success).toBe(false);
  });
});
