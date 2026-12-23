import {
  ReportAudienceSchema,
  ReportDefinitionSchema,
  ReportScheduleSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { BI_REPORT, BI_SCHEDULE, roleId, TENANT, USER } from "../fixtures";
import { GATE_STAFF } from "../fixtures/visitors-gate";
import { server } from "../node";

const rv = TENANT.riverside;
const send = (method: string, path: string, body?: unknown) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: rv,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
const without = (permission: string) => {
  for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
    role.permissions = role.permissions.filter((code) => code !== permission);
  }
};
const makeReport = async () =>
  ReportDefinitionSchema.parse(
    await (
      await send("POST", "/report-definitions", {
        name: "Classes",
        datasetCode: "enrolment_summary",
        columns: ["classGroup"],
        groupBy: [],
        aggregates: [],
        filters: [],
        sort: [],
      })
    ).json(),
  );
const schedule = {
  reportId: BI_REPORT.rvFees,
  frequency: "monthly",
  weekday: null,
  dayOfMonth: 5,
  timeOfDay: "08:30",
  timeZone: "Europe/London",
  recipientStaffProfileIds: [GATE_STAFF.rv],
  format: "pdf",
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M74 sharing", () => {
  it("names only roles that may read reports and active staff of the institution", async () => {
    const audience = ReportAudienceSchema.parse(
      await (await send("GET", "/report-audience")).json(),
    );
    const ids = audience.roles.map(({ id }) => id);
    expect(ids).toContain(roleId(rv, "teacher"));
    expect(ids).not.toContain(roleId(rv, "guardian"));
    expect(ids).not.toContain(roleId(rv, "learner"));
    const profiles = new Map(mockDb.roleProfiles.map((row) => [row.id, row]));
    expect(audience.staff.length).toBeGreaterThan(0);
    for (const { id } of audience.staff) {
      expect(profiles.get(id)).toMatchObject({ tenantId: rv, kind: "staff", status: "active" });
    }
    for (const kind of ["reports", "schedules", "dashboards"]) without(`m74.${kind}.manage`);
    expect((await send("GET", "/report-audience")).status).toBe(403);
  });

  it("lets the owner share with known roles and take it back", async () => {
    const { id } = await makeReport();
    const path = `/report-definitions/${id}/sharing`;
    for (const roles of [
      [roleId(rv, "guardian")],
      [roleId(TENANT.northbridge, "teacher")],
      [roleId(rv, "teacher"), roleId(rv, "teacher")],
      "all",
    ]) {
      expect((await send("POST", path, { sharedRoleIds: roles })).status).toBe(422);
    }
    const shared = await send("POST", path, { sharedRoleIds: [roleId(rv, "teacher")] });
    expect(await shared.json()).toMatchObject({ visibility: "shared" });

    const other = { ...schedule, reportId: id, recipientStaffProfileIds: [GATE_STAFF.rv] };
    expect((await send("POST", "/report-schedules", other)).status).toBe(201);
    expect((await send("POST", path, { sharedRoleIds: [] })).status).toBe(409);
    mockDb.reportSchedules = [];
    const back = await send("POST", path, { sharedRoleIds: [] });
    expect(await back.json()).toMatchObject({ visibility: "private", sharedRoleIds: [] });
  });

  it("refuses to share somebody else's report", async () => {
    const body = { sharedRoleIds: [roleId(rv, "teacher")] };
    const share = (id: string) => send("POST", `/report-definitions/${id}/sharing`, body);
    expect((await share(BI_REPORT.rvFees)).status).toBe(403);
    expect((await share(BI_REPORT.rvAttendance)).status).toBe(404);
  });
});

describe("M74 schedules", () => {
  it("makes, changes and deletes a schedule and works out the next time", async () => {
    const made = await send("POST", "/report-schedules", schedule);
    expect(made.status).toBe(201);
    const row = ReportScheduleSchema.parse(await made.json());
    expect(row).toMatchObject({
      active: true,
      tenantId: rv,
      createdByStaffProfileId: GATE_STAFF.rvLead,
    });
    expect(Date.parse(row.nextRunAt!)).toBeGreaterThan(Date.now());

    const path = `/report-schedules/${row.id}`;
    const daily = { ...schedule, frequency: "daily", dayOfMonth: null };
    expect(await (await send("PATCH", path, daily)).json()).toMatchObject({ frequency: "daily" });
    await send("POST", `${path}/status`, { active: false });
    // A change does not start a paused schedule.
    expect(await (await send("PATCH", path, schedule)).json()).toMatchObject({
      active: false,
      nextRunAt: null,
    });
    const own = await makeReport();
    expect((await send("PATCH", path, { ...schedule, reportId: own.id })).status).toBe(422);
    expect((await send("DELETE", path)).status).toBe(200);
    expect((await send("DELETE", path)).status).toBe(404);
  });

  it("sends only to staff of the institution, and a private report to its owner only", async () => {
    const own = await makeReport();
    const learner = mockDb.roleProfiles.find((p) => p.tenantId === rv && p.kind === "learner")!;
    for (const change of [
      { recipientStaffProfileIds: [] },
      { recipientStaffProfileIds: [learner.id] },
      { recipientStaffProfileIds: [GATE_STAFF.nb] },
      { reportId: BI_REPORT.rvAttendance },
      { reportId: BI_REPORT.nbFees },
      { reportId: own.id },
      { weekday: 1 },
      { nextRunAt: "2030-01-01T00:00:00Z" },
    ]) {
      const answer = await send("POST", "/report-schedules", { ...schedule, ...change });
      expect(answer.status, JSON.stringify(change)).toBe(422);
    }
    const mine = { reportId: own.id, recipientStaffProfileIds: [GATE_STAFF.rvLead] };
    expect((await send("POST", "/report-schedules", { ...schedule, ...mine })).status).toBe(201);
  });

  it("needs the schedule right, and hides schedules of reports the viewer cannot open", async () => {
    const path = `/report-schedules/${BI_SCHEDULE.rvWeekly}`;
    without("m18.fees.read");
    expect((await send("PATCH", path, schedule)).status).toBe(404);
    expect((await send("DELETE", path)).status).toBe(404);
    expect((await send("DELETE", `/report-schedules/${BI_SCHEDULE.nbMonthly}`)).status).toBe(404);
    without("m74.schedules.manage");
    expect((await send("POST", "/report-schedules", schedule)).status).toBe(403);
  });
});
