import { AttentionSchema, type AttentionCode } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

async function list(user: string, tenant: string = TENANT.littleSteps) {
  const headers = { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user };
  const response = await fetch("http://localhost/api/v1/me/attention", { headers });
  expect(response.status).toBe(200);
  const body = AttentionSchema.parse(await response.json());
  const count = (code: AttentionCode) => body.entries.find((row) => row.code === code)?.count ?? 0;
  return { ...body, count };
}

describe("Needs-attention handler", () => {
  it("counts the leave an administrator can decide and drops it once decided", async () => {
    const pending = mockDb.leaveRequests.filter(
      (row) => row.tenantId === TENANT.littleSteps && row.status === "pending",
    );
    expect(pending.length).toBeGreaterThan(0);
    expect((await list(USER.lsPriya)).count("learnerLeave")).toBe(pending.length);
    for (const row of pending) row.status = "approved";
    expect((await list(USER.lsPriya)).count("learnerLeave")).toBe(0);
  });

  it("gives families nothing and says that nothing was checked", async () => {
    expect(await list(USER.lsSunita)).toMatchObject({ entries: [], checked: [] });
  });

  it("puts late work first and names no person", async () => {
    const body = await list(USER.lsPriya);
    const ranks = body.entries.map((row) => ["critical", "warning", "info"].indexOf(row.urgency));
    expect(ranks).toEqual([...ranks].sort());
    expect(body.entries.every((row) => row.late > 0 === (row.urgency !== "info"))).toBe(true);
  });

  it("leaves out a module that is switched off", async () => {
    const m18 = mockDb.entitlements.find(
      (row) => row.tenantId === TENANT.littleSteps && row.moduleId === "M18",
    )!;
    expect((await list(USER.lsPriya)).checked).toContain("overdueFees");
    m18.enabled = false;
    expect((await list(USER.lsPriya)).checked).not.toContain("overdueFees");
  });

  it("follows the campus of the right", async () => {
    const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
    expect(assignment.scope).toEqual({ kind: "campus", targetId: CAMPUS.riversideNorth });
    const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
    const permissions = [...role.permissions, "m18.fees.read"] as typeof role.permissions;
    mockDb.roles.push({ ...role, id: "role-852", permissions });
    assignment.roleId = "role-852";
    const invoice = mockDb.feeInvoices.find((row) => row.tenantId === TENANT.riverside)!;
    Object.assign(invoice, { status: "issued", paid: 0, dueOn: "2026-01-01" });
    mockDb.feeInvoices = [invoice];
    const learner = mockDb.learners.find((row) => row.id === invoice.learnerId)!;
    learner.campusId = CAMPUS.riversideNorth;
    expect((await list(USER.rvTom, TENANT.riverside)).count("overdueFees")).toBe(1);
    learner.campusId = mockDb.campuses.find(
      (row) => row.tenantId === TENANT.riverside && row.id !== CAMPUS.riversideNorth,
    )!.id;
    mockDb.enrolments = [];
    expect((await list(USER.rvTom, TENANT.riverside)).count("overdueFees")).toBe(0);
  });
});
