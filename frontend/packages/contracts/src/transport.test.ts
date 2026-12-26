import { describe, expect, it } from "vitest";
import {
  hasLocation,
  DailyTripsInputSchema,
  DailyTripsResultSchema,
  BoardingScanSchema,
  BoardingScanInputSchema,
  TransportRouteInputSchema,
  DriverAssignmentInputSchema,
  StopAssignmentInputSchema,
  TripStatusInputSchema,
  VehicleInputSchema,
  DelayAlertInputSchema,
  RouteSuggestionDecisionInputSchema,
  DelayAlertSchema,
  DriverAssignmentSchema,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  TransportRouteSchema,
  TransportTripSchema,
  VehiclePositionSchema,
  VehicleSchema,
  type BoardingScan,
  type DriverAssignment,
  type RouteSuggestion,
  type TransportRoute,
  type TransportTrip,
  type Vehicle,
} from "./transport";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const route: TransportRoute = {
  id: "tr-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  code: "R-04",
  name: "Anna Nagar morning",
  direction: "to_campus",
  stops: [
    {
      id: "st-1",
      name: "Tower Park",
      order: 1,
      scheduledTime: "07:05",
      latitude: 13.085,
      longitude: 80.21,
    },
    {
      id: "st-2",
      name: "Shanti Colony",
      order: 2,
      scheduledTime: "07:15",
      latitude: 13.08,
      longitude: 80.215,
    },
    {
      id: "st-3",
      name: "Campus gate",
      order: 3,
      scheduledTime: "07:40",
      latitude: 13.06,
      longitude: 80.24,
    },
  ],
  active: true,
};

const bus: Vehicle = {
  id: "vh-1",
  tenantId: "ten-ax",
  plate: "TN 09 AB 1234",
  seats: 40,
  kind: "bus",
  trackerProvider: "generic-gps",
  fitnessCertificateExpiresOn: "2027-06-30",
  active: true,
};

const crew: DriverAssignment = {
  id: "da-1",
  tenantId: "ten-ax",
  vehicleId: "vh-1",
  driverStaffProfileId: "sp-driver",
  attendantStaffProfileId: "sp-attendant",
  validFrom: "2026-06-01",
  validTo: null,
};

const running: TransportTrip = {
  id: "tt-1",
  tenantId: "ten-ax",
  routeId: "tr-1",
  vehicleId: "vh-1",
  date: "2026-12-18",
  status: "running",
  startedAt: "2026-12-18T01:30:00Z",
  endedAt: null,
  delayMinutes: 20,
};

const boarded: BoardingScan = {
  id: "bs-1",
  tenantId: "ten-ax",
  tripId: "tt-1",
  learnerId: "lrn-1",
  stopId: "st-2",
  event: "boarded",
  method: "card",
  at: "2026-12-18T01:47:00Z",
  clientId: "c6d7e8f9-0a1b-4c36-b748-b3c4d5e6f708",
  deviceId: "dev-bus-1",
  recordedByStaffProfileId: "sp-attendant",
};

const suggestion: RouteSuggestion = {
  id: "rsg-1",
  tenantId: "ten-ax",
  routeId: "tr-1",
  kind: "reorder_stops",
  aiGenerated: true,
  summary: "Serve Shanti Colony before Tower Park to avoid the flyover works",
  reasons: ["Average 14 minutes lost at the flyover over the last 10 trips"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-17T10:00:00Z",
};

const position = {
  vehicleId: "vh-1",
  tripId: "tt-1",
  at: "2026-12-18T01:50:00Z",
  latitude: 13.07,
  longitude: 80.22,
  speedKph: 28,
};

describe("transport contracts accept the M52 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a morning route with three stops", TransportRouteSchema, route],
    ["a bus with tracker", VehicleSchema, bus],
    ["a driver and attendant", DriverAssignmentSchema, crew],
    [
      "a stop assignment",
      StopAssignmentSchema,
      {
        id: "sa-1",
        tenantId: "ten-ax",
        learnerId: "lrn-1",
        routeId: "tr-1",
        stopId: "st-2",
        validFrom: "2026-06-01",
        validTo: null,
        createdAt: "2026-06-01T04:00:00Z",
      },
    ],
    ["a running trip", TransportTripSchema, running],
    ["a vehicle position", VehiclePositionSchema, position],
    ["a boarded scan", BoardingScanSchema, boarded],
    [
      "an absent scan",
      BoardingScanSchema,
      { ...boarded, id: "bs-2", learnerId: "lrn-2", event: "absent", method: "manual" },
    ],
    [
      "a 20-minute delay alert",
      DelayAlertSchema,
      {
        id: "dl-1",
        tenantId: "ten-ax",
        tripId: "tt-1",
        delayMinutes: 20,
        message: "Bus R-04 is running 20 minutes late",
        sentAt: "2026-12-18T01:40:00Z",
        sentByStaffProfileId: "sp-transport",
        recipients: 32,
        delivered: 30,
        failed: 2,
      },
    ],
    ["a pending reorder suggestion", RouteSuggestionSchema, suggestion],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("transport contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["a learner on a vehicle position", VehiclePositionSchema, { ...position, learnerId: "lrn-1" }],
    ["one stop", TransportRouteSchema, { ...route, stops: [route.stops[0]] }],
    [
      "duplicate stop order",
      TransportRouteSchema,
      { ...route, stops: [route.stops[0], { ...route.stops[1]!, order: 1 }] },
    ],
    [
      "times going backwards",
      TransportRouteSchema,
      { ...route, stops: [route.stops[0], { ...route.stops[1]!, scheduledTime: "06:50" }] },
    ],
    ["latitude 91", VehiclePositionSchema, { ...position, latitude: 91 }],
    ["a lowercase plate", VehicleSchema, { ...bus, plate: "tn 09 ab 1234" }],
    [
      "attendant = driver",
      DriverAssignmentSchema,
      { ...crew, attendantStaffProfileId: "sp-driver" },
    ],
    ["completed without endedAt", TransportTripSchema, { ...running, status: "completed" }],
    ["scheduled with startedAt", TransportTripSchema, { ...running, status: "scheduled" }],
    ["a non-uuid clientId", BoardingScanSchema, { ...boarded, clientId: "local-1" }],
    [
      "6 reasons",
      RouteSuggestionSchema,
      { ...suggestion, reasons: ["a", "b", "c", "d", "e", "f"] },
    ],
    ["aiGenerated false", RouteSuggestionSchema, { ...suggestion, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("M52 strict write inputs", () => {
  it("keeps the route, crew and date rules", () => {
    const { id, tenantId, ...routeInput } = route;
    expect(TransportRouteInputSchema.parse(routeInput)).toEqual(routeInput);
    expect(TransportRouteInputSchema.safeParse({ ...routeInput, id, tenantId }).success).toBe(
      false,
    );
    expect(
      TransportRouteInputSchema.safeParse({
        ...routeInput,
        stops: [route.stops[0], route.stops[0]],
      }).success,
    ).toBe(false);
    const driver = {
      vehicleId: crew.vehicleId,
      driverStaffProfileId: crew.driverStaffProfileId,
      attendantStaffProfileId: crew.attendantStaffProfileId,
      validFrom: crew.validFrom,
      validTo: null,
    };
    expect(DriverAssignmentInputSchema.parse(driver)).toEqual(driver);
    expect(
      DriverAssignmentInputSchema.safeParse({
        ...driver,
        attendantStaffProfileId: driver.driverStaffProfileId,
      }).success,
    ).toBe(false);
    expect(
      StopAssignmentInputSchema.safeParse({
        learnerId: boarded.learnerId,
        routeId: route.id,
        stopId: boarded.stopId,
        validFrom: "2026-12-18",
        validTo: "2026-12-17",
      }).success,
    ).toBe(false);
    const vehicle = {
      plate: bus.plate,
      seats: bus.seats,
      kind: bus.kind,
      trackerProvider: bus.trackerProvider,
      fitnessCertificateExpiresOn: bus.fitnessCertificateExpiresOn,
      active: bus.active,
    };
    expect(VehicleInputSchema.parse(vehicle)).toEqual(vehicle);
  });

  it("requires device ids, prohibits coordinates and restricts trip actions", () => {
    const { id, tenantId, recordedByStaffProfileId, ...scan } = boarded;
    expect(BoardingScanInputSchema.parse(scan)).toEqual(scan);
    expect(
      BoardingScanInputSchema.safeParse({
        ...scan,
        id,
        tenantId,
        recordedByStaffProfileId,
      }).success,
    ).toBe(false);
    expect(BoardingScanInputSchema.safeParse({ ...scan, deviceId: null }).success).toBe(false);
    expect(BoardingScanInputSchema.safeParse({ ...scan, latitude: 13 }).success).toBe(false);
    const tap = { at: "2026-12-18T01:40:00Z", clientId: crypto.randomUUID(), deviceId: null };
    const end = { action: "end", delayMinutes: null, ...tap };
    expect(TripStatusInputSchema.parse(end)).toEqual(end);
    for (const wrong of [
      { action: "start", ...tap, delayMinutes: 0 },
      { ...end, delayMinutes: 601 },
      { action: "start" },
      { action: "start", ...tap, clientId: "1" },
      { action: "cancel", ...tap },
    ]) {
      expect(TripStatusInputSchema.safeParse(wrong).success).toBe(false);
    }
    expect(
      DelayAlertInputSchema.parse({ tripId: running.id, delayMinutes: 1, message: "Late" }),
    ).toBeTruthy();
    expect(RouteSuggestionDecisionInputSchema.safeParse({ decision: "pending" }).success).toBe(
      false,
    );
  });
});

it("limits daily trips to 31 days and replacements to one", () => {
  const body = {
    routeId: "route",
    vehicleId: "bus",
    driverStaffProfileId: "driver",
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
    replaceTripId: null,
  };
  expect(DailyTripsInputSchema.safeParse(body).success).toBe(true);
  for (const change of [
    { replaceTripId: "trip" },
    { endsOn: "2027-01-01" },
    { endsOn: "2026-11-30" },
  ])
    expect(DailyTripsInputSchema.safeParse({ ...body, ...change }).success).toBe(false);
  expect(
    DailyTripsResultSchema.safeParse({ id: "route", scheduled: 1, skipped: 0, missing: -1 })
      .success,
  ).toBe(false);
});

it("treats a stop saved at 0, 0 as not placed", () => {
  expect(hasLocation({ latitude: 0, longitude: 0 })).toBe(false);
  expect(hasLocation({ latitude: 0, longitude: 77 })).toBe(true);
});
