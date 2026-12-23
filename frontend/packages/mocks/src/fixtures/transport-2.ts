import type {
  BoardingScan,
  DelayAlert,
  RouteSuggestion,
  TransportTrip,
  VehiclePosition,
} from "@nexus/contracts";
import { TENANT } from "./ids";
import {
  BOARDING_SCAN,
  DELAY_ALERT,
  ROUTE_SUGGESTION,
  STOP_ASSIGNMENT,
  TRANSPORT_ROUTE,
  TRANSPORT_TRIP,
  VEHICLE,
} from "./ids-stage6-transport";
import { STOP_ASSIGNMENTS, TRANSPORT_ROUTES } from "./transport";
import { GATE_STAFF } from "./visitors-gate";

const trips = {
  ls: {
    id: TRANSPORT_TRIP.ls,
    tenantId: TENANT.littleSteps,
    routeId: TRANSPORT_ROUTE.inbound.ls,
    vehicleId: VEHICLE.bus.ls,
    date: "2026-12-17",
    status: "completed",
    // 07:25–08:00 in Bengaluru.
    startedAt: "2026-12-17T01:55:00Z",
    endedAt: "2026-12-17T02:30:00Z",
    delayMinutes: null,
  },
  rv: {
    id: TRANSPORT_TRIP.rv,
    tenantId: TENANT.riverside,
    routeId: TRANSPORT_ROUTE.inbound.rv,
    vehicleId: VEHICLE.bus.rv,
    date: "2026-12-18",
    status: "running",
    // 07:37 in Leeds, twelve minutes after the scheduled first stop.
    startedAt: "2026-12-18T07:37:00Z",
    endedAt: null,
    delayMinutes: 12,
  },
  nb: {
    id: TRANSPORT_TRIP.nb,
    tenantId: TENANT.northbridge,
    routeId: TRANSPORT_ROUTE.inbound.nb,
    vehicleId: VEHICLE.bus.nb,
    date: "2026-12-18",
    status: "scheduled",
    startedAt: null,
    endedAt: null,
    delayMinutes: null,
  },
  ax: {
    id: TRANSPORT_TRIP.ax,
    tenantId: TENANT.apex,
    routeId: TRANSPORT_ROUTE.inbound.ax,
    vehicleId: VEHICLE.bus.ax,
    date: "2026-12-18",
    status: "cancelled",
    startedAt: null,
    endedAt: null,
    delayMinutes: null,
  },
  hm: {
    id: TRANSPORT_TRIP.hm,
    tenantId: TENANT.harmony,
    routeId: TRANSPORT_ROUTE.outbound.hm,
    vehicleId: VEHICLE.bus.hm,
    date: "2026-12-17",
    status: "completed",
    // 15:30–16:05 in Singapore.
    startedAt: "2026-12-17T07:30:00Z",
    endedAt: "2026-12-17T08:05:00Z",
    delayMinutes: null,
  },
} satisfies Record<keyof typeof TRANSPORT_TRIP, TransportTrip>;

export const TRANSPORT_TRIPS: readonly TransportTrip[] = Object.values(trips);

function minutesIntoTrip(startedAt: string, minutes: number): string {
  return new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
}

type StartedTrip = TransportTrip & { startedAt: string };

function positions(trip: StartedTrip, firstStopMinute: number): VehiclePosition[] {
  const route = TRANSPORT_ROUTES.find((row) => row.id === trip.routeId);
  if (!route) throw new Error(`Missing transport route ${trip.routeId}`);
  return route.stops.map(({ latitude, longitude }, index) => ({
    vehicleId: trip.vehicleId,
    tripId: trip.id,
    at: minutesIntoTrip(trip.startedAt, firstStopMinute + index * 10),
    latitude,
    longitude,
    speedKph: 0,
  }));
}

export const VEHICLE_POSITIONS: readonly VehiclePosition[] = [
  ...positions(trips.ls, 0),
  ...positions(trips.rv, 0),
  ...positions(trips.hm, 10),
];

function scan(
  trip: StartedTrip,
  assignmentId: string,
  minutes: number,
  details: Pick<
    BoardingScan,
    "id" | "event" | "method" | "clientId" | "deviceId" | "recordedByStaffProfileId"
  >,
): BoardingScan {
  const assignment = STOP_ASSIGNMENTS.find((row) => row.id === assignmentId);
  if (!assignment) throw new Error(`Missing transport stop assignment ${assignmentId}`);
  return {
    ...details,
    tenantId: trip.tenantId,
    tripId: trip.id,
    learnerId: assignment.learnerId,
    stopId: assignment.stopId,
    at: minutesIntoTrip(trip.startedAt, minutes),
  };
}

const lsBusDevice = "dev-m52bus-ls";

export const BOARDING_SCANS: readonly BoardingScan[] = [
  scan(trips.ls, STOP_ASSIGNMENT.first.ls, 0, {
    id: BOARDING_SCAN.lsAbsent,
    event: "absent",
    method: "manual",
    clientId: "52bc000a-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: lsBusDevice,
    recordedByStaffProfileId: GATE_STAFF.ls,
  }),
  // The boarding entry corrects the earlier absence, which remains in the log.
  scan(trips.ls, STOP_ASSIGNMENT.first.ls, 1, {
    id: BOARDING_SCAN.lsCorrection,
    event: "boarded",
    method: "manual",
    clientId: "52bc000b-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: lsBusDevice,
    recordedByStaffProfileId: GATE_STAFF.ls,
  }),
  scan(trips.ls, STOP_ASSIGNMENT.second.ls, 10, {
    id: BOARDING_SCAN.lsBoarded,
    event: "boarded",
    method: "card",
    clientId: "52bc000c-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: lsBusDevice,
    recordedByStaffProfileId: GATE_STAFF.ls,
  }),
  scan(trips.rv, STOP_ASSIGNMENT.first.rv, 0, {
    id: BOARDING_SCAN.rvBoarded,
    event: "boarded",
    method: "qr",
    clientId: "52bc000d-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: "dev-m52bus-rv",
    recordedByStaffProfileId: GATE_STAFF.rvLead,
  }),
  scan(trips.hm, STOP_ASSIGNMENT.third.hm, 30, {
    id: BOARDING_SCAN.hmAlighted,
    event: "alighted",
    method: "manual",
    clientId: "52bc000e-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.hm,
  }),
];

export const DELAY_ALERTS: readonly DelayAlert[] = [
  {
    id: DELAY_ALERT.rvTraffic,
    tenantId: trips.rv.tenantId,
    tripId: trips.rv.id,
    delayMinutes: trips.rv.delayMinutes,
    message: "The morning campus shuttle is running 12 minutes late due to traffic.",
    sentAt: minutesIntoTrip(trips.rv.startedAt, 13),
    sentByStaffProfileId: GATE_STAFF.rvLead,
    recipients: 3,
    delivered: 3,
    failed: 0,
  },
];

export const ROUTE_SUGGESTIONS: readonly RouteSuggestion[] = [
  {
    id: ROUTE_SUGGESTION.lsPending,
    tenantId: TENANT.littleSteps,
    routeId: TRANSPORT_ROUTE.inbound.ls,
    kind: "reorder_stops",
    aiGenerated: true,
    summary: "Review the order of the first two stops in the morning timetable.",
    reasons: ["Traffic is lighter on the approach to the second stop before the morning peak."],
    decision: "pending",
    decidedAt: null,
    decidedByStaffProfileId: null,
    createdAt: "2026-12-17T04:00:00Z",
  },
  {
    id: ROUTE_SUGGESTION.rvAccepted,
    tenantId: TENANT.riverside,
    routeId: TRANSPORT_ROUTE.inbound.rv,
    kind: "delay_prediction",
    aiGenerated: true,
    summary: "Allow an extra 12 minutes for the morning shuttle in the arrival timetable.",
    reasons: ["Recent vehicle positions are twelve minutes behind the published timetable."],
    decision: "accepted",
    decidedAt: "2026-12-18T07:50:00Z",
    decidedByStaffProfileId: GATE_STAFF.rvLead,
    createdAt: "2026-12-18T07:48:00Z",
  },
  {
    id: ROUTE_SUGGESTION.nbEdited,
    tenantId: TENANT.northbridge,
    routeId: TRANSPORT_ROUTE.inbound.nb,
    kind: "delay_prediction",
    aiGenerated: true,
    summary: "Allow several extra minutes between the first two stops on the timetable.",
    reasons: ["Traffic near the plaza is slower during the scheduled departure window."],
    decision: "edited",
    decidedAt: "2026-12-17T18:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-12-17T17:00:00Z",
  },
  {
    id: ROUTE_SUGGESTION.hmRejected,
    tenantId: TENANT.harmony,
    routeId: TRANSPORT_ROUTE.outbound.hm,
    kind: "reorder_stops",
    aiGenerated: true,
    summary: "Try serving the final two stops in reverse order in the afternoon timetable.",
    reasons: ["Afternoon traffic is forecast to ease earlier on the approach to the final stop."],
    decision: "rejected",
    decidedAt: "2026-12-17T09:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.hm,
    createdAt: "2026-12-17T08:15:00Z",
  },
];
