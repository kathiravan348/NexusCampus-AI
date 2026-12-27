import {
  LeaveBalanceSchema,
  LeavePolicySchema,
  LeaveTypeSchema,
  ShiftAssignmentSchema,
  ShiftSchema,
  StaffAttendanceDaySchema,
  StaffClockEventSchema,
  StaffLeaveRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PERSON, ROLE_PROFILES, STAGE5_PAY_IDS, TENANT, USER } from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const hm = TENANT.harmony;
const nb = TENANT.northbridge;

function staffProfileIdOf(personId: string): string {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff");
  if (!row) throw new Error(`Missing staff profile for ${personId}`);
  return row.id;
}

const rvHelenProfile = staffProfileIdOf(PERSON.rvHelen);
const rvTomProfile = staffProfileIdOf(PERSON.rvTom);
const rvAmiraProfile = staffProfileIdOf(PERSON.rvAmira);
const nbElenaProfile = staffProfileIdOf(PERSON.nbElena);
const hmDanielProfile = staffProfileIdOf(PERSON.hmDaniel);

const rvLeaveId = STAGE5_PAY_IDS[rv].leaveRequest;
const nbLeaveId = STAGE5_PAY_IDS[nb].leaveRequest;
const hmLeaveId = STAGE5_PAY_IDS[hm].leaveRequest;

const ATTENDANCE_ROUTES = [
  "/shifts",
  "/shift-assignments",
  "/staff-clock-events",
  "/staff-attendance-days",
] as const;

const LEAVE_ROUTES = [
  "/leave-types",
  "/leave-policies",
  "/leave-balances",
  "/staff-leave-requests",
  `/staff-leave-requests/${rvLeaveId}`,
] as const;

const ALL_ROUTES = [...ATTENDANCE_ROUTES, ...LEAVE_ROUTES] as const;

const SCOPED_ROUTES = [
  "/shift-assignments",
  "/staff-clock-events",
  "/staff-attendance-days",
  "/leave-balances",
  "/staff-leave-requests",
] as const;

const TENANT_LIST_SCHEMAS: readonly [string, Parser<{ total: number }>, number][] = [
  ["/shifts", pageSchema(ShiftSchema), 1],
  ["/shift-assignments", pageSchema(ShiftAssignmentSchema), 1],
  ["/staff-clock-events", pageSchema(StaffClockEventSchema), 2],
  ["/staff-attendance-days", pageSchema(StaffAttendanceDaySchema), 1],
  ["/leave-types", pageSchema(LeaveTypeSchema), 1],
  ["/leave-policies", pageSchema(LeavePolicySchema), 1],
  ["/leave-balances", pageSchema(LeaveBalanceSchema), 1],
  ["/staff-leave-requests", pageSchema(StaffLeaveRequestSchema), 1],
];

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M49 read handlers", () => {
  it("serves all M49 endpoints and filters to admin with contract-valid rows", async () => {
    const ofRv = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((r) => r.tenantId === rv);
    const byTom = <T extends { tenantId: string; staffProfileId: string }>(rows: readonly T[]) =>
      rows.filter((r) => r.tenantId === rv && r.staffProfileId === rvTomProfile);

    const cases: readonly [string, Parser<{ items: unknown[] }>, readonly unknown[]][] = [
      ["/shifts", pageSchema(ShiftSchema), ofRv(mockDb.shifts)],
      [
        `/shift-assignments?staffProfileId=${rvTomProfile}`,
        pageSchema(ShiftAssignmentSchema),
        byTom(mockDb.shiftAssignments),
      ],
      [
        `/staff-clock-events?staffProfileId=${rvTomProfile}`,
        pageSchema(StaffClockEventSchema),
        byTom(mockDb.staffClockEvents),
      ],
      [
        `/staff-attendance-days?staffProfileId=${rvTomProfile}`,
        pageSchema(StaffAttendanceDaySchema),
        byTom(mockDb.staffAttendanceDays),
      ],
      ["/leave-types", pageSchema(LeaveTypeSchema), ofRv(mockDb.leaveTypes)],
      ["/leave-policies", pageSchema(LeavePolicySchema), ofRv(mockDb.leavePolicies)],
      [
        `/leave-balances?staffProfileId=${rvTomProfile}`,
        pageSchema(LeaveBalanceSchema),
        byTom(mockDb.leaveBalances),
      ],
      [
        `/staff-leave-requests?staffProfileId=${rvTomProfile}`,
        pageSchema(StaffLeaveRequestSchema),
        byTom(mockDb.staffLeaveRequests),
      ],
    ];
    for (const [route, schema, expected] of cases) {
      const { items } = await parse(await get(route), schema);
      // Lists come newest first; the rows themselves stand in the order they were written.
      expect(items).toHaveLength(expected.length);
      expect(items).toEqual(expect.arrayContaining([...expected]));
    }

    const oneLeave = await parse(
      await get(`/staff-leave-requests/${rvLeaveId}`),
      StaffLeaveRequestSchema,
    );
    expect(oneLeave.id).toBe(rvLeaveId);
    expect(oneLeave.reason).toBe("Planned time off.");

    const helenDays = await parse(
      await get(`/staff-attendance-days?staffProfileId=${rvHelenProfile}`),
      pageSchema(StaffAttendanceDaySchema),
    );
    expect(helenDays.items).toHaveLength(0);
  });

  it("lists every M49 endpoint cleanly across all 5 demo tenants", async () => {
    const admins: readonly [string, string][] = [
      [TENANT.littleSteps, USER.lsPriya],
      [TENANT.riverside, USER.rvHelen],
      [TENANT.northbridge, USER.nbRobert],
      [TENANT.apex, USER.axKarthik],
      [TENANT.harmony, USER.hmWeiLing],
    ];
    for (const [tenantId, userId] of admins) {
      for (const [route, schema, expected] of TENANT_LIST_SCHEMAS) {
        const page = await parse(await get(route, userId, tenantId), schema);
        expect(page.total).toBe(expected);
      }
    }
  });

  it("returns 404 without leaking data for cross-tenant ids and filters", async () => {
    const crossTenantRoutes = [
      ...SCOPED_ROUTES.map((route) => `${route}?staffProfileId=${nbElenaProfile}`),
      `/staff-leave-requests/${nbLeaveId}`,
    ];
    for (const route of crossTenantRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      const text = JSON.stringify(body);
      expect(text).not.toContain("@");
      expect(text).not.toMatch(/Elena|Planned|Personal/i);
    }
  });

  it("limits teachers to their own staff profile and returns 404 for others", async () => {
    const tomClock = await parse(
      await get("/staff-clock-events", USER.rvTom),
      pageSchema(StaffClockEventSchema),
    );
    expect(tomClock.items).toHaveLength(2);
    expect(tomClock.items.every((r) => r.staffProfileId === rvTomProfile)).toBe(true);

    const tomDays = await parse(
      await get(`/staff-attendance-days?staffProfileId=${rvTomProfile}`, USER.rvTom),
      pageSchema(StaffAttendanceDaySchema),
    );
    expect(tomDays.items).toHaveLength(1);
    expect(
      (await parse(await get("/leave-balances", USER.rvTom), pageSchema(LeaveBalanceSchema))).items,
    ).toHaveLength(1);
    const tomLeave = await parse(
      await get(`/staff-leave-requests/${rvLeaveId}`, USER.rvTom),
      StaffLeaveRequestSchema,
    );
    expect(tomLeave.reason).toBe("Planned time off.");

    for (const route of SCOPED_ROUTES) {
      const other = route === "/staff-clock-events" ? rvAmiraProfile : rvHelenProfile;
      const res = await get(`${route}?staffProfileId=${other}`, USER.rvTom);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
    }

    for (const route of SCOPED_ROUTES) {
      const res = await get(route, USER.rvAmira);
      expect(res.status).toBe(200);
      expect((await res.json()).items).toHaveLength(0);
    }

    const amiraOtherLeave = await get(`/staff-leave-requests/${rvLeaveId}`, USER.rvAmira);
    expect(amiraOtherLeave.status).toBe(404);
    const amiraBody = await amiraOtherLeave.json();
    expect(amiraBody).toMatchObject({ error: { code: "not_found" } });
    expect(JSON.stringify(amiraBody)).not.toMatch(/Tom|Planned/i);
    expect(
      (await get(`/staff-clock-events?staffProfileId=${rvTomProfile}`, USER.rvAmira)).status,
    ).toBe(404);
  });

  it("redacts leave reason and document without ownership or approve grant", async () => {
    const ownerView = await parse(
      await get(`/staff-leave-requests/${hmLeaveId}`, USER.hmDaniel, hm),
      StaffLeaveRequestSchema,
    );
    expect(ownerView.reason).toBe("Personal appointment.");
    expect(ownerView.document).not.toBeNull();

    const approverView = await parse(
      await get(`/staff-leave-requests/${hmLeaveId}`, USER.hmWeiLing, hm),
      StaffLeaveRequestSchema,
    );
    expect(approverView.reason).toBe("Personal appointment.");
    expect(approverView.document).not.toBeNull();

    for (const role of mockDb.roles.filter((r) => r.tenantId === hm)) {
      role.permissions = role.permissions.filter((p) => p !== "m49.leave.approve");
    }

    const listRedacted = await parse(
      await get(`/staff-leave-requests?staffProfileId=${hmDanielProfile}`, USER.hmWeiLing, hm),
      pageSchema(StaffLeaveRequestSchema),
    );
    expect(listRedacted.items).toHaveLength(1);
    expect(listRedacted.items[0]?.reason).toBeNull();
    expect(listRedacted.items[0]?.document).toBeNull();

    const detailRedacted = await parse(
      await get(`/staff-leave-requests/${hmLeaveId}`, USER.hmWeiLing, hm),
      StaffLeaveRequestSchema,
    );
    expect(detailRedacted.reason).toBeNull();
    expect(detailRedacted.document).toBeNull();
  });

  it("denies guardian and learner with 403 on every M49 endpoint", async () => {
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body).toMatchObject({ error: { code: "forbidden" } });
        expect(JSON.stringify(body)).not.toContain("@");
      }
    }
  });

  it("enforces separate m49.attendance.read and m49.leave.request grants", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m49.leave.request");
    }
    for (const route of ATTENDANCE_ROUTES) expect((await get(route)).status).toBe(200);
    for (const route of LEAVE_ROUTES) expect((await get(route)).status).toBe(403);

    resetMockDb();
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m49.attendance.read");
    }
    for (const route of ATTENDANCE_ROUTES) expect((await get(route)).status).toBe(403);
    for (const route of LEAVE_ROUTES) expect((await get(route)).status).toBe(200);
  });

  it("returns 403 module_disabled when M49 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M49"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("keeps to one status of leave and starts with the next to begin among those that wait", async () => {
    const row = mockDb.staffLeaveRequests.find((r) => r.id === rvLeaveId)!;
    const waiting = { status: "pending", decidedByStaffProfileId: null, decidedAt: null } as const;
    mockDb.staffLeaveRequests.push(
      { ...row, ...waiting, id: "slr-late", from: "2027-03-02", to: "2027-03-02" },
      { ...row, ...waiting, id: "slr-soon", from: "2027-01-05", to: "2027-01-05" },
    );
    const ids = async (route: string, user?: string) =>
      (await parse(await get(route, user), pageSchema(StaffLeaveRequestSchema))).items.map(
        (item) => item.id,
      );
    expect(await ids("/staff-leave-requests")).toEqual(["slr-late", "slr-soon", rvLeaveId]);
    expect(await ids("/staff-leave-requests?status=pending")).toEqual(["slr-soon", "slr-late"]);
    expect(await ids("/staff-leave-requests?status=pending", USER.rvAmira)).toEqual([]);
    expect((await get("/staff-leave-requests?status=maybe")).status).toBe(400);
  });
});
