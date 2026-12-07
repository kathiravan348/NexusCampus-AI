import {
  FACILITY_BOOKING,
  MAINTENANCE_AI_TRIAGE,
  MAINTENANCE_TICKET,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useFacilityBookings,
  useMaintenanceAiTriages,
  useMaintenancePlans,
  useMaintenanceTicket,
  useMaintenanceTickets,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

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
