import type { FacilityBookingInput, MaintenanceTicketInput } from "@nexus/contracts";
import {
  FACILITY_BOOKING,
  MAINTENANCE_AI_TRIAGE,
  MAINTENANCE_TICKET,
  ROOM,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { listOutbox } from "@nexus/offline";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCancelFacilityBooking,
  useDecideBooking,
  useDecideTicketTriage,
  useFacilityBookings,
  useMaintenanceAiTriages,
  useMaintenancePlans,
  useMaintenanceTicket,
  useMaintenanceTickets,
  useRaiseMaintenanceTicket,
  useRequestBooking,
  useSetTicketStatus,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

const booking: FacilityBookingInput = {
  roomId: ROOM.rvSouth[1],
  purpose: "Book the room for an activity",
  startsAt: "2099-01-19T14:00:00Z",
  endsAt: "2099-01-19T15:00:00Z",
  attendees: 2,
};

function watchPosts() {
  const posts: { path: string; key: string | null }[] = [];
  const track = ({ request }: { request: Request }) => {
    if (request.method === "POST")
      posts.push({
        path: new URL(request.url).pathname,
        key: request.headers.get("Idempotency-Key"),
      });
  };
  server.events.on("request:start", track);
  return { posts, stop: () => server.events.removeListener("request:start", track) };
}

describe("M59 hooks", () => {
  it("loads all M59 facility hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        bookings: useFacilityBookings(),
        tickets: useMaintenanceTickets(),
        ticket: useMaintenanceTicket(MAINTENANCE_TICKET.rvIt),
        noTicket: useMaintenanceTicket(null),
        plans: useMaintenancePlans(),
        triages: useMaintenanceAiTriages(),
        triagesByTicket: useMaintenanceAiTriages(MAINTENANCE_TICKET.rvPlumbing),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.bookings.data?.total).toBe(2);
        expect(r.tickets.data?.total).toBe(2);
        expect(r.ticket.data?.id).toBe(MAINTENANCE_TICKET.rvIt);
        expect(r.noTicket.fetchStatus).toBe("idle");
        expect(r.plans.data?.total).toBe(2);
        expect(r.triages.data?.total).toBe(1);
        expect(r.triagesByTicket.data?.items.map((item) => item.id)).toEqual([
          MAINTENANCE_AI_TRIAGE.rvPlumbing,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads own bookings and tickets for a teacher and own bookings for a learner", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const teacher = renderHook(
      () => ({
        bookings: useFacilityBookings(),
        tickets: useMaintenanceTickets(),
        ticket: useMaintenanceTicket(MAINTENANCE_TICKET.rvIt),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(teacher.result.current.bookings.data?.items.map((item) => item.id)).toEqual([
          FACILITY_BOOKING.rvConfirmedMorning,
        ]);
        expect(teacher.result.current.tickets.data?.items.map((item) => item.id)).toEqual([
          MAINTENANCE_TICKET.rvIt,
        ]);
        expect(teacher.result.current.ticket.data?.id).toBe(MAINTENANCE_TICKET.rvIt);
      },
      { timeout: 5000 },
    );

    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbJordan });
    const learner = renderHook(() => useFacilityBookings(), {
      wrapper: wrapper({ db: freshDb() }),
    });

    await waitFor(
      () => {
        expect(learner.result.current.data?.items.map((item) => item.id)).toEqual([
          FACILITY_BOOKING.nbRequested,
        ]);
      },
      { timeout: 5000 },
    );
  });
});

describe("M59 write hooks", () => {
  it("posts online writes with distinct keys and refreshes the affected booking, ticket and triage reads", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const index = mockDb.maintenanceAiTriages.findIndex(
      ({ id }) => id === MAINTENANCE_AI_TRIAGE.rvPlumbing,
    );
    mockDb.maintenanceAiTriages[index] = {
      ...mockDb.maintenanceAiTriages[index]!,
      decision: "pending",
      finalCategory: null,
      finalPriority: null,
      decidedByStaffProfileId: null,
      decidedAt: null,
    };
    const { result } = renderHook(
      () => ({
        request: useRequestBooking(),
        decide: useDecideBooking(),
        cancel: useCancelFacilityBooking(),
        setStatus: useSetTicketStatus(),
        decideTriage: useDecideTicketTriage(),
        bookings: useFacilityBookings(),
        tickets: useMaintenanceTickets(),
        ticket: useMaintenanceTicket(MAINTENANCE_TICKET.rvPlumbing),
        triage: useMaintenanceAiTriages(MAINTENANCE_TICKET.rvPlumbing),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        expect(result.current.triage.data?.total).toBe(1);
        expect(result.current.ticket.data?.assignedToStaffProfileId).toBeTruthy();
      },
      { timeout: 5000 },
    );
    const staffProfileId = result.current.ticket.data?.assignedToStaffProfileId;
    expect(staffProfileId).toBeTruthy();
    const { posts, stop } = watchPosts();
    let bookingId = "";
    try {
      await act(async () => {
        bookingId = (await result.current.request.mutateAsync(booking)).id;
        await result.current.decide.mutateAsync({ bookingId, input: { decision: "confirmed" } });
        await result.current.cancel.mutateAsync({ bookingId });
        await result.current.setStatus.mutateAsync({
          ticketId: MAINTENANCE_TICKET.rvPlumbing,
          input: { status: "assigned", assignedToStaffProfileId: staffProfileId },
        });
        await result.current.decideTriage.mutateAsync({
          triageId: MAINTENANCE_AI_TRIAGE.rvPlumbing,
          input: { decision: "edited", finalCategory: "hvac", finalPriority: "urgent" },
        });
      });
      await waitFor(
        () => {
          expect(
            result.current.bookings.data?.items.find(({ id }) => id === bookingId)?.status,
          ).toBe("cancelled");
          expect(result.current.ticket.data).toMatchObject({
            status: "assigned",
            category: "hvac",
          });
          expect(
            result.current.tickets.data?.items.find(
              ({ id }) => id === MAINTENANCE_TICKET.rvPlumbing,
            )?.category,
          ).toBe("hvac");
          expect(result.current.triage.data?.items[0]?.decision).toBe("edited");
        },
        { timeout: 5000 },
      );
      expect(posts.map(({ path }) => path)).toEqual([
        "/api/v1/facility-bookings",
        `/api/v1/facility-bookings/${bookingId}/decision`,
        `/api/v1/facility-bookings/${bookingId}/cancel`,
        `/api/v1/maintenance-tickets/${MAINTENANCE_TICKET.rvPlumbing}/status`,
        `/api/v1/maintenance-ai-triages/${MAINTENANCE_AI_TRIAGE.rvPlumbing}/decision`,
      ]);
      expect(posts.every(({ key }) => key)).toBe(true);
      expect(new Set(posts.map(({ key }) => key)).size).toBe(posts.length);
    } finally {
      stop();
    }
  });

  it("queues only the maintenance report and sends it once after reconnect", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderHook(
      () => ({
        request: useRequestBooking(),
        decide: useDecideBooking(),
        cancel: useCancelFacilityBooking(),
        raise: useRaiseMaintenanceTicket(),
        setStatus: useSetTicketStatus(),
        decideTriage: useDecideTicketTriage(),
        tickets: useMaintenanceTickets(),
      }),
      { wrapper: wrapper({ db }) },
    );
    const ticket: MaintenanceTicketInput = {
      clientId: crypto.randomUUID(),
      roomId: null,
      assetId: null,
      locationText: "Stairwell",
      description: "Loose handrail",
      category: "civil",
      priority: "normal",
      reportedAt: "2026-11-10T08:00:00Z",
    };
    const { posts, stop } = watchPosts();
    try {
      await act(async () => {
        const r = result.current;
        expect((await r.raise.mutateAsync(ticket)).queued).toBe(true);
        await expect(r.request.mutateAsync(booking)).rejects.toThrow("Connect to save");
        const bookingId = FACILITY_BOOKING.rvConfirmedMorning;
        await expect(
          r.decide.mutateAsync({ bookingId, input: { decision: "confirmed" } }),
        ).rejects.toThrow("Connect to save");
        await expect(r.cancel.mutateAsync({ bookingId })).rejects.toThrow("Connect to save");
        await expect(
          r.setStatus.mutateAsync({
            ticketId: MAINTENANCE_TICKET.rvIt,
            input: { status: "in_progress" },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          r.decideTriage.mutateAsync({
            triageId: MAINTENANCE_AI_TRIAGE.rvPlumbing,
            input: { decision: "accepted" },
          }),
        ).rejects.toThrow("Connect to save");
      });
      const entries = await listOutbox(db, { tenantId: TENANT.riverside, userId: USER.rvTom });
      expect(entries).toEqual([
        expect.objectContaining({
          moduleId: "M59",
          operation: "maintenance.ticket",
          mergeRule: "lww-audited",
          payload: ticket,
        }),
      ]);
      expect(posts).toEqual([]);
      act(() => {
        online.mockReturnValue(true);
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(
        async () => {
          expect(await db.outbox.toArray()).toHaveLength(0);
          expect(
            result.current.tickets.data?.items.filter(
              ({ clientId }) => clientId === ticket.clientId,
            ),
          ).toHaveLength(1);
        },
        { timeout: 5000 },
      );
      expect(posts).toEqual([
        { path: "/api/v1/maintenance-tickets", key: entries[0]?.idempotencyKey },
      ]);
    } finally {
      stop();
    }
  });
});
