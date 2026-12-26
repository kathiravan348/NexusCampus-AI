import type {
  Dashboard,
  Dataset,
  NlReportDraft,
  ReportDefinition,
  ReportRun,
  ReportSchedule,
} from "@nexus/contracts";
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

type Field = Dataset["fields"][number];

function field(
  key: string,
  type: Field["type"],
  sensitivity: Field["sensitivity"] = "public",
): Field {
  return { key, labelKey: `m74.field.${key}`, type, sensitivity };
}

/** D216 rule 3: sealed columns are excluded entirely; restricted fields require restricted access. */
export const BI_DATASETS: readonly Dataset[] = [
  {
    code: "attendance_daily",
    moduleId: "M17",
    name: "Daily attendance",
    permission: "m17.attendance.read",
    fields: [
      field("date", "date"),
      field("classGroup", "string"),
      field("attendedCount", "integer"),
      field("learnerCount", "integer"),
      field("learnerDisplayName", "string", "personal"),
    ],
  },
  {
    code: "fee_collections",
    moduleId: "M18",
    name: "Fee collections",
    permission: "m18.fees.read",
    fields: [
      field("date", "date"),
      field("feeHead", "string"),
      field("collectedMinor", "minor_units"),
      field("currency", "string"),
      field("feesOutstandingMinor", "minor_units", "restricted"),
    ],
  },
  {
    code: "enrolment_summary",
    moduleId: "M17",
    name: "Enrolment summary",
    permission: "m17.attendance.read",
    fields: [
      field("academicYear", "string"),
      field("classGroup", "string"),
      field("learnerCount", "integer"),
      field("capacity", "integer"),
    ],
  },
  {
    code: "staff_attendance",
    moduleId: "M49",
    name: "Staff attendance",
    permission: "m49.attendance.read",
    fields: [
      field("date", "date"),
      field("department", "string"),
      field("attendedCount", "integer"),
      field("staffCount", "integer"),
    ],
  },
  {
    code: "assessment_marks",
    moduleId: "M20",
    name: "Marks",
    permission: "m20.marks.read",
    fields: [
      field("date", "date"),
      field("classGroup", "string"),
      field("subject", "string"),
      field("markedCount", "integer"),
      field("missedCount", "integer"),
      field("markPercent", "integer"),
    ],
  },
  {
    code: "exam_seats",
    moduleId: "M21",
    name: "Exam seats",
    permission: "m21.exams.read",
    fields: [
      field("date", "date"),
      field("exam", "string"),
      field("classGroup", "string"),
      field("subject", "string"),
      field("seatCount", "integer"),
    ],
  },
  {
    code: "admissions",
    moduleId: "M12",
    name: "Admissions",
    permission: "m12.admissions.read",
    fields: [
      field("date", "date"),
      field("program", "string"),
      field("applicationCount", "integer"),
      field("offeredCount", "integer"),
      field("enrolledCount", "integer"),
      field("rejectedCount", "integer"),
      field("withdrawnCount", "integer"),
    ],
  },
  {
    code: "transport_trips",
    moduleId: "M52",
    name: "Transport trips",
    permission: "m52.transport.manage",
    fields: [
      field("date", "date"),
      field("route", "string"),
      field("tripCount", "integer"),
      field("completedCount", "integer"),
      field("cancelledCount", "integer"),
      field("lateCount", "integer"),
      field("delayMinutes", "integer"),
    ],
  },
  {
    code: "library_loans",
    moduleId: "M39",
    name: "Library loans",
    permission: "m39.circulation.manage",
    fields: [
      field("date", "date"),
      field("campus", "string"),
      field("loanCount", "integer"),
      field("returnedCount", "integer"),
      field("overdueCount", "integer"),
    ],
  },
];

const scopes = [
  { tenantId: TENANT.littleSteps, key: "ls" },
  { tenantId: TENANT.riverside, key: "rv" },
  { tenantId: TENANT.northbridge, key: "nb" },
  { tenantId: TENANT.apex, key: "ax" },
  { tenantId: TENANT.harmony, key: "hm" },
] as const;

const createdAt = "2026-12-01T09:00:00Z";
const updatedAt = "2026-12-20T09:00:00Z";
const timestamps = { createdAt, updatedAt };

const attendance: NlReportDraft["draft"] = {
  columns: ["date", "attendedCount", "learnerCount"],
  groupBy: ["date"],
  filters: [{ field: "date", op: "gte", value: "2026-12-01" }],
  aggregates: [
    { field: "attendedCount", fn: "sum" },
    { field: "learnerCount", fn: "sum" },
  ],
  sort: [{ field: "date", direction: "asc" }],
};

export const BI_REPORT_DEFINITIONS: readonly ReportDefinition[] = scopes.flatMap(
  ({ tenantId, key }): ReportDefinition[] => [
    {
      ...timestamps,
      ...attendance,
      id: BI_REPORT[`${key}Attendance`],
      tenantId,
      ownerStaffProfileId: GATE_STAFF[key],
      name: "Daily attendance totals",
      datasetCode: "attendance_daily",
      visibility: "private",
      sharedRoleIds: [],
    },
    {
      ...timestamps,
      id: BI_REPORT[`${key}Fees`],
      tenantId,
      ownerStaffProfileId: GATE_STAFF[key],
      name: "Collections by fee head",
      datasetCode: "fee_collections",
      columns: ["feeHead", "currency", "collectedMinor"],
      groupBy: ["feeHead", "currency"],
      filters: [{ field: "date", op: "gte", value: "2026-12-01" }],
      aggregates: [{ field: "collectedMinor", fn: "sum" }],
      sort: [{ field: "feeHead", direction: "asc" }],
      visibility: "shared",
      sharedRoleIds: [roleId(tenantId, "admin")],
    },
  ],
);

const runAt = "2026-12-20T10:00:00Z";
const finishedAt = "2026-12-20T10:01:00Z";
const runDefaults = {
  createdAt: runAt,
  startedAt: runAt,
  finishedAt,
  fileId: null,
  errorCode: null,
};

const rvRunSpecs: Pick<ReportRun, "id" | "status" | "format">[] = [
  { id: BI_RUN.rvCsv, status: "succeeded", format: "csv" },
  { id: BI_RUN.rvXlsx, status: "queued", format: "xlsx" },
  { id: BI_RUN.rvPdf, status: "failed", format: "pdf" },
  { id: BI_RUN.rvRunning, status: "running", format: "screen" },
];

export const BI_REPORT_RUNS: readonly ReportRun[] = [
  ...scopes.map(({ tenantId, key }): ReportRun => ({
    ...runDefaults,
    id: BI_RUN[`${key}Screen`],
    tenantId,
    reportId: BI_REPORT[`${key}Attendance`],
    requestedByStaffProfileId: GATE_STAFF[key],
    status: "succeeded",
    format: "screen",
    rowCount: 15,
  })),
  ...rvRunSpecs.map(({ id, status, format }): ReportRun => ({
    id,
    status,
    format,
    tenantId: TENANT.riverside,
    reportId: BI_REPORT.rvFees,
    requestedByStaffProfileId: GATE_STAFF.rv,
    createdAt: runAt,
    startedAt: status === "queued" ? null : runAt,
    finishedAt: status === "succeeded" || status === "failed" ? finishedAt : null,
    rowCount: status === "succeeded" ? 4 : null,
    fileId: status === "succeeded" ? "fil-m74-rv-csv" : null,
    errorCode: status === "failed" ? "EXPORT_FAILED" : null,
  })),
];

const scheduleDefaults = {
  createdAt,
  timeOfDay: "09:00",
  weekday: null,
  dayOfMonth: null,
  format: "csv" as const,
  active: true,
};

export const BI_REPORT_SCHEDULES: readonly ReportSchedule[] = [
  {
    ...scheduleDefaults,
    id: BI_SCHEDULE.rvWeekly,
    tenantId: TENANT.riverside,
    reportId: BI_REPORT.rvFees,
    frequency: "weekly",
    weekday: 1,
    timeZone: "Europe/London",
    recipientStaffProfileIds: [GATE_STAFF.rv, GATE_STAFF.rvLead],
    nextRunAt: "2026-12-28T09:00:00Z",
    createdByStaffProfileId: GATE_STAFF.rv,
  },
  {
    ...scheduleDefaults,
    id: BI_SCHEDULE.nbMonthly,
    tenantId: TENANT.northbridge,
    reportId: BI_REPORT.nbFees,
    frequency: "monthly",
    dayOfMonth: 1,
    timeZone: "Asia/Kolkata",
    recipientStaffProfileIds: [GATE_STAFF.nb],
    nextRunAt: "2027-01-01T03:30:00Z",
    createdByStaffProfileId: GATE_STAFF.nb,
  },
  {
    ...scheduleDefaults,
    id: BI_SCHEDULE.lsInactive,
    tenantId: TENANT.littleSteps,
    reportId: BI_REPORT.lsFees,
    frequency: "daily",
    timeZone: "Asia/Kolkata",
    recipientStaffProfileIds: [GATE_STAFF.ls],
    active: false,
    nextRunAt: null,
    createdByStaffProfileId: GATE_STAFF.ls,
  },
];

export const BI_DASHBOARDS: readonly Dashboard[] = scopes.map(({ tenantId, key }) => ({
  ...timestamps,
  id: BI_DASHBOARD[key],
  tenantId,
  ownerStaffProfileId: GATE_STAFF[key],
  name: "Operations overview",
  visibility: "private",
  sharedRoleIds: [],
  tiles: (["Attendance", "Fees"] as const).map((kind, index) => ({
    id: BI_TILE[`${key}${kind}`],
    reportId: BI_REPORT[`${key}${kind}`],
    chart: kind === "Attendance" ? "line" : "bar",
    x: index * 6,
    y: 0,
    w: 6,
    h: 4,
  })),
  embed:
    key === "rv"
      ? { enabled: true, allowedOrigins: ["https://riverside.example"] }
      : { enabled: false, allowedOrigins: [] },
}));

// D216 rule 2: the AI suggests aggregate reports; decisions belong to staff.
const draftDefaults = {
  tenantId: TENANT.riverside,
  askedByStaffProfileId: GATE_STAFF.rv,
  createdAt,
  decidedByStaffProfileId: GATE_STAFF.rvLead,
  decidedAt: updatedAt,
};
export const BI_NL_REPORT_DRAFTS: readonly NlReportDraft[] = [
  {
    ...draftDefaults,
    id: BI_NL_DRAFT.pending,
    question: "Show daily attendance totals for December.",
    datasetCode: "attendance_daily",
    draft: attendance,
    reasons: ["Daily grouping shows attendance changes over time."],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
  },
  {
    ...draftDefaults,
    id: BI_NL_DRAFT.accepted,
    question: "Show enrolment totals by class group.",
    datasetCode: "enrolment_summary",
    draft: {
      columns: ["classGroup", "learnerCount"],
      groupBy: ["classGroup"],
      filters: [],
      aggregates: [{ field: "learnerCount", fn: "sum" }],
      sort: [{ field: "classGroup", direction: "asc" }],
    },
    reasons: ["Class grouping summarizes enrolment across groups."],
    decision: "accepted",
  },
  {
    ...draftDefaults,
    id: BI_NL_DRAFT.rejected,
    question: "Summarize staff attendance by department.",
    datasetCode: "staff_attendance",
    draft: {
      columns: ["department", "attendedCount"],
      groupBy: ["department"],
      filters: [],
      aggregates: [{ field: "attendedCount", fn: "sum" }],
      sort: [],
    },
    reasons: ["Department totals provide an aggregated view."],
    decision: "rejected",
  },
];
