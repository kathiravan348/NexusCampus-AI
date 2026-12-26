import { AttentionSchema, HomeFiguresSchema, KpiSchema, type FiguresHome } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, PERSON, TENANT, USER } from "../fixtures";
import { server } from "../node";
import { daysBefore, monthsBack } from "./figures-parts";

const NOW = "2026-11-24T08:00:00Z";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
  vi.useRealTimers();
});
afterAll(() => server.close());

async function get(path: string, user: string, tenant: string) {
  const headers = { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user };
  const response = await fetch(`http://localhost/api/v1${path}`, { headers });
  expect(response.status).toBe(200);
  return (await response.json()) as unknown;
}

async function home(code: FiguresHome, user: string, tenant: string = TENANT.littleSteps) {
  const { homes } = HomeFiguresSchema.parse(await get("/me/figures", user, tenant));
  const found = homes.find((row) => row.home === code);
  return {
    figure: (name: string) => found?.figures.find((row) => row.code === name),
    points: (name: string) => found?.series.find((row) => row.code === name)?.points,
  };
}

function useNow() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
}

describe("Home figures handler", () => {
  it("counts days and months back across a year", () => {
    expect(daysBefore("2026-01-01", 1)).toBe("2025-12-31");
    expect(monthsBack("2026-01-31", 1)).toBe("2025-12-01");
  });

  it("gives a leader the last school day, the one before and the missing registers", async () => {
    useNow();
    const sessions = mockDb.attendanceSessions.filter((row) => row.tenantId === TENANT.littleSteps);
    const [first, second] = [sessions[0]!, { ...sessions[0]!, id: "ses-853-a" }];
    const open = { ...first, id: "ses-853-b", date: "2026-11-23", status: "open" as const };
    Object.assign(first, { date: "2026-11-23", status: "submitted" });
    Object.assign(second, { date: "2026-11-20", status: "submitted" });
    mockDb.attendanceSessions = [first, second, open];
    const mark = mockDb.attendanceMarks.find((row) => row.tenantId === TENANT.littleSteps)!;
    mockDb.attendanceMarks = [
      { ...mark, id: "m-1", sessionId: first.id, status: "present" },
      { ...mark, id: "m-2", learnerId: "other", sessionId: first.id, status: "present" },
      // A correction is a new mark; only the last one counts.
      { ...mark, id: "m-4", learnerId: "other", sessionId: first.id, status: "absent" },
      { ...mark, id: "m-3", sessionId: second.id, status: "late" },
    ];
    const leader = await home("leader", USER.lsPriya);
    expect(leader.figure("attendance")).toMatchObject({
      value: 50,
      previous: 100,
      on: "2026-11-23",
      missing: 1,
    });
    expect(leader.points("attendanceDays")?.map((row) => row.value)).toEqual([100, 50]);
  });

  it("compares the fees of this month with the same days of last month", async () => {
    useNow();
    const payment = mockDb.feePayments.find((row) => row.tenantId === TENANT.littleSteps)!;
    const paid = (id: string, receivedAt: string, amount: number) => ({
      ...payment,
      id,
      receivedAt,
      amount,
      status: "succeeded" as const,
    });
    mockDb.feePayments = [
      paid("p-1", "2026-11-02T08:00:00Z", 500),
      paid("p-2", "2026-10-24T08:00:00Z", 300),
      paid("p-3", "2026-10-25T08:00:00Z", 90),
    ];
    const leader = await home("leader", USER.lsPriya);
    expect(leader.figure("feesMonth")).toMatchObject({ value: 500, previous: 300 });
    expect(leader.points("feesMonths")?.map((row) => row.value)).toEqual([0, 0, 0, 0, 390, 500]);
  });

  it("gives a teacher only the own lessons, submissions and assessments", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const own = mockDb.roleProfiles.find(
      (row) => row.personId === PERSON.lsArjun && row.kind === "staff",
    )!;
    const slot = mockDb.timetableSlots.find((row) => row.staffProfileIds.includes(own.id))!;
    const year = mockDb.calendars.find((row) => row.id === slot.academicYearId)!;
    vi.setSystemTime(new Date("2026-11-24T08:00:00Z")); // a Tuesday
    const lesson = { ...slot, weekday: 2, periodId: null, effectiveFrom: "2026-06-01" } as const;
    mockDb.timetableSlots = [
      { ...lesson, id: "slot-854-a", effectiveTo: null },
      { ...lesson, id: "slot-854-b", effectiveTo: "2026-11-23" },
      { ...lesson, id: "slot-854-c", effectiveTo: null, weekday: 3 },
      { ...lesson, id: "slot-854-d", effectiveTo: null, staffProfileIds: ["someone"] },
    ];
    Object.assign(year, { startsOn: "2026-06-01", endsOn: "2027-03-31", holidays: [] });
    const assessment = mockDb.assessments.find((row) => row.tenantId === TENANT.littleSteps)!;
    const offering = mockDb.subjectOfferings.find(
      (row) => row.id === assessment.subjectOfferingId,
    )!;
    offering.staffProfileIds = [own.id];
    mockDb.assessments = ["2026-11-23", "2026-11-24", "2026-12-01", "2026-12-02"].map(
      (dueOn, n) => ({
        ...assessment,
        id: `asm-854-${n}`,
        status: "open",
        dueOn,
      }),
    );
    const teacher = await home("teacher", USER.lsArjun);
    expect(teacher.figure("lessonsToday")?.value).toBe(1);
    expect(teacher.figure("assessmentsWeek")?.value).toBe(2);
    const waiting = teacher.figure("toMark")!.value;
    const work = mockDb.assignments.find((row) =>
      mockDb.courseSpaces.some(
        (space) =>
          space.id === row.courseSpaceId &&
          space.status === "published" &&
          space.staffProfileIds.includes(own.id),
      ),
    )!;
    work.status = "published";
    const sent = mockDb.assignmentSubmissions.find((row) => row.tenantId === TENANT.littleSteps)!;
    mockDb.assignmentSubmissions.push({
      ...sent,
      id: "sub-854",
      assignmentId: work.id,
      status: "late",
    });
    expect((await home("teacher", USER.lsArjun)).figure("toMark")!.value).toBeGreaterThan(waiting);

    year.holidays = [{ date: "2026-11-24", name: "Holiday" }];
    expect((await home("teacher", USER.lsArjun)).figure("lessonsToday")?.value).toBe(0);
    expect((await home("teacher", USER.lsPriya)).figure("lessonsToday")).toBeUndefined();
  });

  it("gives a person who manages fees the money of today and of the next days", async () => {
    useNow();
    const role = mockDb.roles.find((row) => row.tenantId === TENANT.littleSteps && row.system)!;
    const permissions = ["m18.fees.read", "m18.fees.manage"] as typeof role.permissions;
    mockDb.roles.push({ ...role, id: "role-855", permissions });
    const own = mockDb.roleAssignments.find((row) => row.userId === USER.lsPriya)!;
    const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.lsArjun)!;
    Object.assign(assignment, { roleId: "role-855", scope: own.scope });
    const payment = mockDb.feePayments.find((row) => row.tenantId === TENANT.littleSteps)!;
    const paid = { ...payment, status: "succeeded" as const, amount: 700 };
    mockDb.feePayments = [
      { ...paid, id: "p-today", receivedAt: "2026-11-23T19:00:00Z" }, // 24 November in India
      { ...paid, id: "p-before", receivedAt: "2026-11-23T18:00:00Z" },
    ];
    const invoice = mockDb.feeInvoices.find((row) => row.tenantId === TENANT.littleSteps)!;
    const due = (dueOn: string, n: number) => ({
      ...invoice,
      id: `inv-855-${n}`,
      status: "issued" as const,
      total: 10 ** n,
      paid: 0,
      dueOn,
    });
    mockDb.feeInvoices = ["2026-11-23", "2026-11-24", "2026-12-01", "2026-12-02"].map(due);
    const accounts = await home("accounts", USER.lsArjun);
    expect(accounts.figure("feesToday")?.value).toBe(700);
    expect(accounts.figure("feesMonth")?.value).toBe(1400);
    expect(accounts.figure("feesOverdue")?.value).toBe(1);
    expect(accounts.figure("feesWeek")?.value).toBe(110);
    expect((await home("accounts", USER.lsPriya)).figure("feesToday")).toBeUndefined();
  });

  it("shows transport and gate staff the numbers of today", async () => {
    useNow();
    const { tenantId } = mockDb.transportRoutes.find((row) => row.tenantId === TENANT.littleSteps)!;
    const role = mockDb.roles.find((row) => row.tenantId === tenantId && row.system)!;
    const permissions = ["m52.transport.manage", "m60.visitor.read", "m60.visitor.manage"];
    mockDb.roles.push({ ...role, id: "role-856", permissions } as typeof role);
    const own = mockDb.roleAssignments.find((row) => row.userId === USER.lsPriya)!;
    const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.lsArjun)!;
    Object.assign(assignment, { roleId: "role-856", scope: own.scope });
    const trip = mockDb.transportTrips.find((row) => row.tenantId === tenantId)!;
    const today = { ...trip, date: "2026-11-24", startedAt: null, endedAt: null };
    mockDb.transportTrips = [
      { ...today, id: "t-1", status: "scheduled", delayMinutes: null },
      { ...today, id: "t-2", status: "running", startedAt: NOW, delayMinutes: 5 },
      { ...today, id: "t-3", status: "cancelled", delayMinutes: null },
      { ...today, id: "t-4", status: "scheduled", delayMinutes: null, date: "2026-11-25" },
    ];
    const pass = mockDb.visitorPasses.find((row) => row.tenantId === tenantId)!;
    const visit = (id: string, status: typeof pass.status, from: string, to: string) => ({
      ...pass,
      id,
      status,
      expectedFrom: `2026-11-24T${from}:00Z`,
      expectedTo: `2026-11-24T${to}:00Z`,
    });
    mockDb.visitorPasses = [
      visit("v-1", "checked_in", "06:00", "09:00"),
      visit("v-2", "checked_in", "05:00", "07:00"),
      visit("v-3", "pre_registered", "09:00", "10:00"),
      visit("v-4", "pre_registered", "05:00", "07:00"),
      visit("v-5", "pre_registered", "19:00", "20:00"), // 25 November in India
    ];
    const transport = await home("transport", USER.lsArjun);
    const codes = ["tripsToday", "tripsRunning", "tripsDelayed", "tripsNoTaker"];
    expect(codes.map((code) => transport.figure(code)?.value)).toEqual([2, 1, 1, 1]);
    const gate = await home("gate", USER.lsArjun);
    const visits = ["visitorsInside", "visitorsExpected", "visitorsLate"];
    expect(visits.map((code) => gate.figure(code)?.value)).toEqual([2, 1, 1]);
    expect(gate.figure("childrenCollected")).toBeUndefined();
    const list = AttentionSchema.parse(await get("/me/attention", USER.lsArjun, tenantId));
    expect(list.entries.map((row) => [row.code, row.count, row.late])).toEqual([
      ["visitorsLate", 1, 1],
      ["tripsNoTaker", 1, 0],
    ]);
  });

  it("gives families nothing", async () => {
    const body = await get("/me/figures", USER.lsSunita, TENANT.littleSteps);
    expect(HomeFiguresSchema.parse(body).homes).toEqual([]);
  });

  it("follows the campus and the rights of the leader, also in the older totals", async () => {
    const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
    expect(assignment.scope).toEqual({ kind: "campus", targetId: CAMPUS.riversideNorth });
    const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
    const permissions = ["m18.fees.read", "m28.dashboards.read"] as typeof role.permissions;
    mockDb.roles.push({ ...role, id: "role-853", permissions });
    assignment.roleId = "role-853";
    const invoice = mockDb.feeInvoices.find((row) => row.tenantId === TENANT.riverside)!;
    Object.assign(invoice, { status: "issued", paid: 0, dueOn: "2026-01-01" });
    mockDb.feeInvoices = [invoice];
    mockDb.enrolments = [];
    const learner = mockDb.learners.find((row) => row.id === invoice.learnerId)!;
    const other = mockDb.campuses.find(
      (row) => row.tenantId === TENANT.riverside && row.id !== CAMPUS.riversideNorth,
    )!;
    for (const [campusId, owed] of [
      [CAMPUS.riversideNorth, invoice.total],
      [other.id, 0],
    ] as const) {
      learner.campusId = campusId;
      const leader = await home("leader", USER.rvTom, TENANT.riverside);
      expect(leader.figure("feesOverdue")?.value).toBe(owed);
      expect(leader.figure("applications")).toBeUndefined();
      const totals = KpiSchema.array().parse(
        await get("/dashboards/kpis", USER.rvTom, TENANT.riverside),
      );
      expect(totals.map((row) => [row.code, row.value])).toEqual([
        ["collected", 0],
        ["outstanding", owed],
      ]);
    }
  });
});
