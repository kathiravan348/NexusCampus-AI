import { HomeFiguresSchema, KpiSchema, type FiguresHome } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";
import { daysBefore, monthsBack } from "./figures";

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
      { ...mark, id: "m-2", sessionId: first.id, status: "absent" },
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
