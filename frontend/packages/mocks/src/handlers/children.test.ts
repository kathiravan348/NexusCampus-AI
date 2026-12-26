import { ChildrenHomeSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const LS = TENANT.littleSteps;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
  vi.useRealTimers();
});
afterAll(() => server.close());

async function children(user: string, tenant: string = LS) {
  const headers = { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user };
  const response = await fetch("http://localhost/api/v1/me/children", { headers });
  expect(response.status).toBe(200);
  return ChildrenHomeSchema.parse(await response.json()).children;
}

describe("Children home handler", () => {
  it("gives a guardian one entry per child, each with its own numbers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T08:00:00Z"));
    const invoice = mockDb.feeInvoices.find((row) => row.tenantId === LS)!;
    const { currency } = mockDb.institutions.find((row) => row.tenantId === LS)!.locale;
    const bill = (id: string, learnerId: string, dueOn: string, paid: number) => ({
      ...invoice,
      ...{ id, learnerId, dueOn, paid, currency, total: 100 },
      status: paid === 100 ? ("paid" as const) : ("issued" as const),
    });
    mockDb.feeInvoices = [
      bill("i-1", LEARNER.lsRohan, "2026-11-23", 0),
      bill("i-2", LEARNER.lsRohan, "2026-11-24", 40),
      bill("i-3", LEARNER.lsRohan, "2026-11-01", 100),
      bill("i-4", LEARNER.lsKavya, "2026-11-01", 0),
    ];
    const found = await children(USER.lsSunita);
    expect(found.map((row) => row.learnerId).sort()).toEqual(
      [LEARNER.lsIshaan, LEARNER.lsRohan].sort(),
    );
    const rohan = found.find((row) => row.learnerId === LEARNER.lsRohan)!;
    const ishaan = found.find((row) => row.learnerId === LEARNER.lsIshaan)!;
    expect(rohan.waiting.find((row) => row.code === "feesDue")).toMatchObject({
      count: 2,
      late: 1,
      oldestOn: "2026-11-23",
      urgency: "warning",
    });
    expect(rohan.figures.find((row) => row.code === "feesOpen")).toMatchObject({
      value: 160,
      currency,
    });
    expect(ishaan.waiting.some((row) => row.code === "feesDue")).toBe(false);
    expect(ishaan.checked).toContain("feesDue");
    // Work to hand in is on the learner's own page only.
    expect(rohan.checked).not.toContain("assignmentsDue");
  });

  it("asks a guardian only for trips of the own child without a decision", async () => {
    const trip = mockDb.trips.find((row) => row.tenantId === LS)!;
    const plan = mockDb.tripVersions.find((row) => row.tripId === trip.id)!;
    Object.assign(plan, { version: trip.currentVersion, departsAt: "2099-05-01T04:00:00Z" });
    Object.assign(trip, { status: "open_for_consent", learnerIds: [LEARNER.lsRohan] });
    mockDb.trips = [trip];
    mockDb.tripConsents = [];
    const asked = async () =>
      (await children(USER.lsSunita))
        .filter((row) => row.waiting.some((entry) => entry.code === "tripConsents"))
        .map((row) => row.learnerId);
    expect(await asked()).toEqual([LEARNER.lsRohan]);
    trip.status = "planning";
    expect(await asked()).toEqual([]);
  });

  it("is empty for staff and leaders, and while the institution is being set up", async () => {
    expect(await children(USER.lsPriya)).toEqual([]);
    expect(await children(USER.lsArjun)).toEqual([]);
    for (const id of Object.keys(mockDb.liveAt)) mockDb.liveAt[id] = null;
    expect(await children(USER.lsSunita)).toEqual([]);
  });
});
