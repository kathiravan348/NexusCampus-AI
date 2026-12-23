import {
  FileLinkSchema,
  NlReportDraftSchema,
  ReportDefinitionSchema,
  ReportResultSchema,
  ReportRunSchema,
  ReportScheduleSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { BI_NL_DRAFT, BI_REPORT, BI_RUN, BI_SCHEDULE, TENANT, USER } from "../fixtures";
import { server } from "../node";
import { nextRunAt } from "./schedule-time";

const rv = TENANT.riverside;
const post = (path: string, body: unknown, method = "POST", user: string = USER.rvHelen) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: user,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const decide = (id: string, body: unknown) => post(`/report-drafts/${id}/decision`, body);
const setActive = (id: string, active: unknown) =>
  post(`/report-schedules/${id}/status`, { active });
const without = (permission: string) => {
  for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
    role.permissions = role.permissions.filter((code) => code !== permission);
  }
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M74 write handlers", () => {
  it("accepts a draft once, as a private report of the person who decided", async () => {
    for (const body of [
      { decision: "accepted" },
      { decision: "accepted", name: " " },
      { decision: "rejected", name: "x" },
      { decision: "edited", name: "x" },
    ]) {
      expect((await decide(BI_NL_DRAFT.pending, body)).status, JSON.stringify(body)).toBe(422);
    }
    const reports = mockDb.reportDefinitions.length;
    const runs = mockDb.reportRuns.length;
    const accept = { decision: "accepted", name: "Attendance" };
    const answer = await decide(BI_NL_DRAFT.pending, accept);
    expect(answer.status).toBe(200);
    const row = NlReportDraftSchema.parse(await answer.json());
    expect(mockDb.reportDefinitions).toHaveLength(reports + 1);
    expect(mockDb.reportDefinitions.at(-1)).toMatchObject({
      tenantId: rv,
      name: "Attendance",
      visibility: "private",
      sharedRoleIds: [],
      ownerStaffProfileId: row.decidedByStaffProfileId,
    });
    expect(mockDb.reportRuns).toHaveLength(runs);
    expect((await decide(BI_NL_DRAFT.pending, accept)).status).toBe(409);
    expect((await decide(BI_NL_DRAFT.rejected, accept)).status).toBe(409);
  });

  it("hides drafts and schedules on data the viewer may not read", async () => {
    const draft = mockDb.nlReportDrafts.find((row) => row.id === BI_NL_DRAFT.pending)!;
    const dataset = mockDb.biDatasets.find((row) => row.code === draft.datasetCode)!;
    without(dataset.permission);
    expect((await decide(draft.id, { decision: "rejected" })).status).toBe(404);
    mockDb.reportDefinitions = [];
    expect((await setActive(BI_SCHEDULE.rvWeekly, false)).status).toBe(404);
    expect((await setActive(BI_SCHEDULE.nbMonthly, false)).status).toBe(404);
  });

  it("needs its right for each action", async () => {
    without("m74.reports.manage");
    without("m74.schedules.manage");
    expect((await decide(BI_NL_DRAFT.pending, { decision: "rejected" })).status).toBe(403);
    expect((await setActive(BI_SCHEDULE.rvWeekly, false)).status).toBe(403);
  });

  it("pauses and resumes a schedule and works out the next time itself", async () => {
    expect((await setActive(BI_SCHEDULE.rvWeekly, "no")).status).toBe(422);
    expect((await setActive(BI_SCHEDULE.rvWeekly, true)).status).toBe(409);
    expect((await setActive(BI_SCHEDULE.rvWeekly, false)).status).toBe(200);
    const answer = await setActive(BI_SCHEDULE.rvWeekly, true);
    const row = ReportScheduleSchema.parse(await answer.json());
    expect(Date.parse(row.nextRunAt!)).toBeGreaterThan(Date.now());
  });
});

describe("running a report", () => {
  const run = (id: string) => post(`/report-definitions/${id}/runs`, undefined);

  it("answers with rows, records who ran it, and logs no cell", async () => {
    const answer = await run(BI_REPORT.rvFees);
    expect(answer.status).toBe(201);
    const result = ReportResultSchema.parse(await answer.json());
    expect(result.columns.map((column) => column.field)).toEqual([
      "feeHead",
      "currency",
      "collectedMinor",
    ]);
    expect(result.rows.map((row) => row[0])).toEqual(["Transport", "Tuition"]);
    expect(mockDb.reportRuns.at(-1)).toEqual(result.run);
    expect(JSON.stringify(mockDb.auditEvents.at(-1))).not.toMatch(/Tuition|60200/);
  });

  it("follows the rights the viewer has now, even for their own report", async () => {
    const runs = mockDb.reportRuns.length;
    expect((await run(BI_REPORT.nbFees)).status).toBe(404);
    mockDb.reportDefinitions = mockDb.reportDefinitions.map((row) =>
      row.id === BI_REPORT.rvFees
        ? { ...row, columns: [...row.columns, "feesOutstandingMinor"] }
        : row,
    );
    without("m18.fees.manage");
    expect((await run(BI_REPORT.rvFees)).status).toBe(404);
    without("m17.attendance.read");
    expect((await run(BI_REPORT.rvAttendance)).status).toBe(404);
    without("m74.reports.run");
    expect((await run(BI_REPORT.rvFees)).status).toBe(403);
    expect(mockDb.reportRuns).toHaveLength(runs);
  });
});

describe("report files", () => {
  const make = (id: string, format: unknown = "csv") =>
    post(`/report-definitions/${id}/exports`, { format });
  const link = (id: string) =>
    fetch(`http://localhost/api/v1/report-runs/${id}/file`, {
      headers: { [MOCK_HEADER.tenant]: rv, [MOCK_HEADER.user]: USER.rvHelen },
    });
  const made = async () => ReportRunSchema.parse(await (await make(BI_REPORT.rvFees)).json());

  it("makes a file and logs who made and who opened it", async () => {
    expect((await make(BI_REPORT.rvFees, "screen")).status).toBe(422);
    const run = await made();
    expect(run).toMatchObject({ format: "csv", status: "succeeded", rowCount: 2 });
    const events = mockDb.auditEvents.length;
    const answer = await link(run.id);
    const file = FileLinkSchema.parse(await answer.json());
    expect(Date.parse(file.expiresAt) - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000);
    expect(mockDb.auditEvents).toHaveLength(events + 1);
    expect(JSON.stringify(mockDb.auditEvents.at(-1))).not.toContain(file.url);
  });

  it("opens only one's own file, for seven days, with the rights of now", async () => {
    // Made by another person.
    expect((await link(BI_RUN.rvCsv)).status).toBe(404);
    const run = await made();
    const setFinished = (at: number) => {
      const time = new Date(at).toISOString();
      mockDb.reportRuns = mockDb.reportRuns.map((row) =>
        row.id === run.id ? { ...row, createdAt: time, startedAt: time, finishedAt: time } : row,
      );
    };
    const day = 86_400_000;
    setFinished(Date.now() - 6.9 * day);
    expect((await link(run.id)).status).toBe(200);
    setFinished(Date.now() - 7 * day);
    expect((await link(run.id)).status).toBe(404);
    setFinished(Date.now());
    without("m18.fees.read");
    expect((await link(run.id)).status).toBe(404);
    expect((await make(BI_REPORT.rvFees)).status).toBe(404);
    without("m74.reports.export");
    expect((await link(run.id)).status).toBe(403);
    expect((await make(BI_REPORT.rvFees)).status).toBe(403);
  });
});

describe("making reports", () => {
  const input = {
    name: "Fees by head",
    datasetCode: "fee_collections",
    columns: ["feeHead", "collectedMinor"],
    groupBy: ["feeHead"],
    aggregates: [{ field: "collectedMinor", fn: "sum" }],
    filters: [],
    sort: [],
  };
  const make = async () =>
    ReportDefinitionSchema.parse(await (await post("/report-definitions", input)).json());

  it("takes only data open to the viewer, and sets owner and sharing itself", async () => {
    without("m18.fees.manage");
    for (const change of [
      { columns: ["feeHead", "feesOutstandingMinor"], aggregates: [] },
      { columns: ["feeHead", "nothing"], aggregates: [] },
      { aggregates: [{ field: "feeHead", fn: "sum" }] },
      { datasetCode: "no_such_data" },
      { visibility: "shared" },
      { ownerStaffProfileId: "somebody" },
    ]) {
      const answer = await post("/report-definitions", { ...input, ...change });
      expect(answer.status, JSON.stringify(change)).toBe(422);
      expect(await answer.text()).not.toMatch(/feesOutstandingMinor|no_such_data/);
    }
    expect(await make()).toMatchObject({ visibility: "private", sharedRoleIds: [], tenantId: rv });
    without("m18.fees.read");
    expect((await post("/report-definitions", input)).status).toBe(422);
  });

  it("lets only the owner change or delete a report", async () => {
    const own = await make();
    const path = `/report-definitions/${own.id}`;
    expect((await post(path, { ...input, name: "Renamed" }, "PATCH")).status).toBe(200);
    const other = {
      ...input,
      datasetCode: "enrolment_summary",
      columns: ["classGroup"],
      groupBy: [],
      aggregates: [],
    };
    expect((await post(path, other, "PATCH")).status).toBe(422);
    // Shared with this person's role, but not theirs.
    const shared = `/report-definitions/${BI_REPORT.rvFees}`;
    expect((await post(shared, input, "PATCH")).status).toBe(403);
    expect((await post(shared, undefined, "DELETE")).status).toBe(403);
    // Private to somebody else.
    const hidden = `/report-definitions/${BI_REPORT.rvAttendance}`;
    expect((await post(hidden, undefined, "DELETE")).status).toBe(404);
    expect((await post(path, undefined, "DELETE")).status).toBe(200);
    expect((await post(path, undefined, "DELETE")).status).toBe(404);
  });

  it("keeps a report that a schedule or dashboard uses", async () => {
    const own = await make();
    const path = `/report-definitions/${own.id}`;
    const [schedule] = mockDb.reportSchedules.filter((row) => row.tenantId === rv);
    mockDb.reportSchedules = [{ ...schedule!, id: "schedule-test", reportId: own.id }];
    expect((await post(path, undefined, "DELETE")).status).toBe(409);
    mockDb.reportSchedules = [];
    expect((await post(path, undefined, "DELETE")).status).toBe(200);
    without("m74.reports.manage");
    expect((await post("/report-definitions", input)).status).toBe(403);
  });
});

describe("nextRunAt", () => {
  const base = { weekday: null, dayOfMonth: null, timeOfDay: "09:00", timeZone: "Europe/London" };
  it.each([
    ["later today", { ...base, frequency: "daily" }, "2026-12-23T08:59:00Z", "2026-12-23T09:00"],
    [
      "not the same minute",
      { ...base, frequency: "daily" },
      "2026-12-23T09:00:00Z",
      "2026-12-24T09:00",
    ],
    ["in summer time", { ...base, frequency: "daily" }, "2027-03-28T00:30:00Z", "2027-03-28T08:00"],
    [
      "next Monday",
      { ...base, frequency: "weekly", weekday: 1 },
      "2026-12-23T08:00:00Z",
      "2026-12-28T09:00",
    ],
    [
      "next month, in India",
      { ...base, frequency: "monthly", dayOfMonth: 1, timeZone: "Asia/Kolkata" },
      "2026-12-01T04:00:00Z",
      "2027-01-01T03:30",
    ],
    [
      "by the local date, not the UTC one",
      { ...base, frequency: "daily", timeOfDay: "01:00", timeZone: "Asia/Kolkata" },
      "2026-12-23T19:00:00Z",
      "2026-12-23T19:30",
    ],
  ] as const)("is %s", (_name, schedule, now, expected) => {
    expect(nextRunAt(schedule, now)).toBe(`${expected}:00.000Z`);
  });
});
