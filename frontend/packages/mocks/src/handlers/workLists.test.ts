import type { FacilityBooking, MaintenanceTicket } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const admin = { tenantId: TENANT.riverside, userId: USER.rvHelen };

async function readItems(path: string, viewer: typeof admin): Promise<Record<string, unknown>[]> {
  const response = await fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: viewer.tenantId, [MOCK_HEADER.user]: viewer.userId },
  });
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { items: Record<string, unknown>[] }).items;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => resetMockDb());
afterAll(() => server.close());

/** NEX-921: what waits for somebody comes first, then the newest. */
describe("work lists", () => {
  it("shows the latest journal entries and stock movements first", async () => {
    const booked = (await readItems("/journal-entries", admin)).map((x) => String(x["postedOn"]));
    expect(booked).toEqual([...booked].sort().reverse());
    const moved = (await readItems("/stock-movements", admin)).map((x) => String(x["occurredAt"]));
    expect(moved.length).toBeGreaterThan(1);
    expect(moved).toEqual([...moved].sort().reverse());
  });

  it("filters assets by kind and state and refuses an unknown word", async () => {
    const all = await readItems("/assets", admin);
    const one = all[0]!;
    const some = await readItems(
      `/assets?category=${one["category"]}&status=${one["status"]}`,
      admin,
    );
    expect(some.map((x) => x["id"])).toContain(one["id"]);
    expect(some.every((x) => x["category"] === one["category"])).toBe(true);
    await expect(readItems("/assets?status=gone", admin)).rejects.toThrow("400");
  });

  it("shows open tickets by urgency, then the finished ones", async () => {
    const base = mockDb.maintenanceTickets.find((x) => x.tenantId === admin.tenantId)!;
    const ticket = (id: string, more: Partial<MaintenanceTicket>) => ({ ...base, id, ...more });
    const done = { resolvedAt: base.updatedAt, resolutionNote: "Done" };
    mockDb.maintenanceTickets.splice(
      0,
      Infinity,
      ticket("closed-urgent", { ...done, status: "closed", priority: "urgent" }),
      ticket("open-low", { status: "open", priority: "low", ...NOT_DONE }),
      ticket("open-urgent", { status: "open", priority: "urgent", ...NOT_DONE }),
    );
    const ids = (await readItems("/maintenance-tickets", admin)).map((x) => x["id"]);
    expect(ids).toEqual(["open-urgent", "open-low", "closed-urgent"]);
  });

  it("shows requested bookings, then the next one, then the latest past one", async () => {
    const base = mockDb.facilityBookings.find((x) => x.tenantId === admin.tenantId)!;
    const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const booking = (id: string, days: number, more: Partial<FacilityBooking> = {}) => ({
      ...base,
      status: "cancelled" as const,
      rejectionNote: null,
      decidedAt: null,
      decidedByStaffProfileId: null,
      id,
      startsAt: at(days),
      endsAt: at(days + 0.1),
      ...more,
    });
    mockDb.facilityBookings.splice(
      0,
      Infinity,
      booking("long-ago", -9),
      booking("in-a-week", 7),
      booking("asked", 20, { status: "requested" }),
      booking("yesterday", -1),
      booking("tomorrow", 1),
    );
    const ids = (await readItems("/facility-bookings", admin)).map((x) => x["id"]);
    expect(ids).toEqual(["asked", "tomorrow", "in-a-week", "yesterday", "long-ago"]);
  });
});

const NOT_DONE = {
  resolvedAt: null,
  resolutionNote: null,
  assignedToStaffProfileId: null,
} as const;
