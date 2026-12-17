import { TENANT, USER } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useBoardingScans,
  useDelayAlerts,
  useDriverAssignments,
  useRouteSuggestions,
  useStopAssignments,
  useTransportRoutes,
  useTransportTrips,
  useVehiclePositions,
  useVehicles,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M52 hooks", () => {
  it("loads each transport endpoint with the supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const routeId = "m52rt-rv-inbound";
    const tripId = "m52tp-rv-daily";
    const vehicleId = "m52vh-rv-bus";
    const { result } = renderHook(
      () => ({
        routes: useTransportRoutes({ direction: "to_campus" }),
        vehicles: useVehicles({ active: true }),
        trips: useTransportTrips({ routeId, date: "2026-12-18", status: "running" }),
        positions: useVehiclePositions(tripId),
        stops: useStopAssignments({ routeId }),
        scans: useBoardingScans({ tripId }),
        alerts: useDelayAlerts({ tripId }),
        drivers: useDriverAssignments({ vehicleId }),
        suggestions: useRouteSuggestions({ kind: "delay_prediction", decision: "accepted" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.routes.data?.items.map((row) => row.id)).toEqual([routeId]);
        expect(hooks.vehicles.data?.items.map((row) => row.id)).toEqual([
          vehicleId,
          "m52vh-rv-minibus",
        ]);
        expect(hooks.trips.data?.items.map((row) => row.id)).toEqual([tripId]);
        expect(hooks.positions.data?.items.map((row) => row.tripId)).toEqual([
          tripId,
          tripId,
          tripId,
        ]);
        expect(hooks.stops.data?.items.map((row) => row.routeId)).toEqual([
          routeId,
          routeId,
          routeId,
        ]);
        expect(hooks.scans.data?.items.map((row) => row.id)).toEqual(["m52bs-rv-boarded"]);
        expect(hooks.alerts.data?.items.map((row) => row.id)).toEqual(["m52dl-rv-traffic"]);
        expect(hooks.drivers.data?.items.map((row) => row.id)).toEqual(["m52da-rv-bus"]);
        expect(hooks.suggestions.data?.items.map((row) => row.id)).toEqual(["m52sg-rv-accepted"]);
      },
      { timeout: 5000 },
    );
  });

  it.each([null, ""])("keeps positions idle without a trip id (%s)", async (tripId) => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({ restoring: useIsRestoring(), positions: useVehiclePositions(tripId) }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
    expect(result.current.positions.fetchStatus).toBe("idle");
    expect(result.current.positions.status).toBe("pending");
  });
});
