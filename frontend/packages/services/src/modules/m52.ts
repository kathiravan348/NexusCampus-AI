import {
  BusDutySchema,
  BusRosterSchema,
  BoardingScanSchema,
  DelayAlertSchema,
  DriverAssignmentSchema,
  PAGE_SIZE_MAX,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  TransportRouteSchema,
  TransportTripSchema,
  VehiclePositionSchema,
  VehicleSchema,
  pageSchema,
  type RouteDirection,
  type RouteSuggestionDecision,
  type RouteSuggestionKind,
  type TransportTripStatus,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery, NO_PERSIST } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const TransportRoutePage = pageSchema(TransportRouteSchema);
const VehiclePage = pageSchema(VehicleSchema);
const TransportTripPage = pageSchema(TransportTripSchema);
const VehiclePositionPage = pageSchema(VehiclePositionSchema);
const StopAssignmentPage = pageSchema(StopAssignmentSchema);
const BoardingScanPage = pageSchema(BoardingScanSchema);
const DelayAlertPage = pageSchema(DelayAlertSchema);
const DriverAssignmentPage = pageSchema(DriverAssignmentSchema);
const RouteSuggestionPage = pageSchema(RouteSuggestionSchema);

export interface TransportRouteFilters {
  readonly campusId?: string;
  readonly direction?: RouteDirection;
  readonly active?: boolean;
}

export interface VehicleFilters {
  readonly active?: boolean;
}

export interface TransportTripFilters {
  readonly routeId?: string;
  readonly status?: TransportTripStatus;
  readonly date?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface StopAssignmentFilters {
  readonly learnerId?: string;
  readonly routeId?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface BoardingScanFilters {
  readonly tripId?: string;
  readonly learnerId?: string;
}

export interface DelayAlertFilters {
  readonly tripId?: string;
}

export interface DriverAssignmentFilters {
  readonly vehicleId?: string;
}

export interface RouteSuggestionFilters {
  readonly kind?: RouteSuggestionKind;
  readonly decision?: RouteSuggestionDecision;
}

export function useTransportRoutes(filters: TransportRouteFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.routes(s, filters),
    (c, signal) =>
      c.get("/transport-routes", TransportRoutePage, { ...all, ...filters }, { signal }),
  );
}

export function useVehicles(filters: VehicleFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.vehicles(s, filters),
    (c, signal) => c.get("/vehicles", VehiclePage, { ...all, ...filters }, { signal }),
  );
}

export function useTransportTrips(filters: TransportTripFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.trips(s, filters),
    (c, signal) => c.get("/transport-trips", TransportTripPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    { keepPrevious: filters.page !== undefined },
  );
}

export function useVehiclePositions(tripId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m52.positions(s, tripId),
    (c, signal) =>
      c.get(
        `/transport-trips/${encodeURIComponent(tripId ?? "")}/positions`,
        VehiclePositionPage,
        all,
        { signal },
      ),
    Boolean(tripId),
    NO_PERSIST,
  );
}

export function useStopAssignments(filters: StopAssignmentFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.stopAssignments(s, filters),
    (c, signal) =>
      c.get("/stop-assignments", StopAssignmentPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    { keepPrevious: filters.page !== undefined },
  );
}

export function useBoardingScans(filters: BoardingScanFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.boardingScans(s, filters),
    (c, signal) => c.get("/boarding-scans", BoardingScanPage, { ...all, ...filters }, { signal }),
  );
}

export function useDelayAlerts(filters: DelayAlertFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.delayAlerts(s, filters),
    (c, signal) => c.get("/delay-alerts", DelayAlertPage, { ...all, ...filters }, { signal }),
  );
}

export function useDriverAssignments(filters: DriverAssignmentFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.driverAssignments(s, filters),
    (c, signal) =>
      c.get("/driver-assignments", DriverAssignmentPage, { ...all, ...filters }, { signal }),
  );
}

export function useRouteSuggestions(filters: RouteSuggestionFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m52.routeSuggestions(s, filters),
    (c, signal) =>
      c.get("/route-suggestions", RouteSuggestionPage, { ...all, ...filters }, { signal }),
  );
}

const RosterPage = pageSchema(BusRosterSchema);
export function useBusDuties() {
  return useScopedQuery(queryKeys.m52.duties, (client, signal) =>
    client.get("/bus-duties", RosterPage, all, { signal }),
  );
}
export function useBusDuty(id: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m52.duty(s, id),
    (client, signal) =>
      client.get(
        "/transport-trips/" + encodeURIComponent(id ?? "") + "/duty",
        BusDutySchema,
        {},
        { signal },
      ),
    Boolean(id),
  );
}
