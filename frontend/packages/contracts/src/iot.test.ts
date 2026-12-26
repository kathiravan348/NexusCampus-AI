import { describe, expect, it } from "vitest";
import {
  IotAccessEventSchema,
  IotDoorEventSchema,
  IotDeviceIdentitySchema,
  IotDeviceSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  IotReadingSchema,
} from "./iot";

const createdAt = "2026-12-01T09:00:00Z";
const later = "2026-12-01T10:00:00Z";
const earlier = "2026-12-01T08:00:00Z";
const device = {
  id: "reader-1",
  tenantId: "tenant-1",
  name: "Gate reader",
  kind: "access_reader",
  providerKey: "generic-reader",
  externalId: "reader-001",
  edgeNodeId: "edge-1",
  facilityId: "facility-1",
  status: "active",
  installedAt: createdAt,
  retiredAt: null,
  createdAt,
};
const identity = {
  deviceId: device.id,
  certificateFingerprint: "ab".repeat(32),
  issuedAt: createdAt,
  expiresAt: "2028-01-05T09:00:00Z",
  revokedAt: null,
};
const reading = {
  id: "reading-1",
  deviceId: "sensor-1",
  metric: "temperature_c",
  value: -2.5,
  recordedAt: createdAt,
  receivedAt: later,
};
const event = {
  id: "event-1",
  tenantId: device.tenantId,
  deviceId: device.id,
  clientId: "client-1",
  direction: "in",
  subjectKind: "learner",
  subjectId: "learner-1",
  credential: "card",
  outcome: "granted",
  deniedReason: null,
  occurredAt: createdAt,
  recordedOffline: false,
  syncedAt: later,
};
const denied = {
  ...event,
  outcome: "denied",
  subjectId: null,
  deniedReason: "unknown_card",
  recordedOffline: true,
  syncedAt: null,
};
const meter = {
  id: "meter-1",
  tenantId: device.tenantId,
  deviceId: "meter-device-1",
  utility: "electricity",
  unit: "kwh",
  facilityId: null,
  lastReadingAt: null,
};
const suggestion = {
  id: "suggestion-1",
  tenantId: device.tenantId,
  meterIds: [meter.id],
  action: "schedule_change",
  summary: "Adjust cooling schedule",
  estimatedSavingKwh: 12.5,
  reasons: ["High energy readings outside operating hours"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt,
};
const accepted = {
  ...suggestion,
  decision: "accepted",
  decidedByStaffProfileId: "staff-1",
  decidedAt: later,
};

describe("IoT devices", () => {
  it.each([
    device,
    {
      ...device,
      kind: "environment_sensor",
      edgeNodeId: null,
      facilityId: null,
      status: "pending",
      installedAt: null,
    },
    { ...device, kind: "energy_meter", status: "retired", retiredAt: later },
    { ...device, kind: "occupancy_counter", status: "faulty" },
  ])("accepts valid device states", (value) => {
    expect(IotDeviceSchema.parse(value)).toEqual(value);
  });

  it.each([
    { latitude: 12.5 },
    { edgeNodeId: null },
    { installedAt: null },
    { status: "pending" },
    { status: "retired" },
    { status: "retired", retiredAt: earlier },
    { retiredAt: later },
    { providerKey: "Invalid" },
    { externalId: " " },
    { externalId: "x".repeat(121) },
  ])("rejects invalid devices (%j)", (changes) => {
    expect(IotDeviceSchema.safeParse({ ...device, ...changes }).success).toBe(false);
  });
});

describe("IoT device identity", () => {
  it.each([identity, { ...identity, revokedAt: createdAt }])(
    "accepts public identities",
    (value) => {
      expect(IotDeviceIdentitySchema.parse(value)).toEqual(value);
    },
  );

  it.each([
    { certificateFingerprint: "a".repeat(63) },
    { certificateFingerprint: "A".repeat(64) },
    { expiresAt: "2028-01-06T09:00:00Z" },
    { expiresAt: createdAt },
    { revokedAt: earlier },
    { privateKey: "private" },
    { openBaoPath: "key-path" },
  ])("rejects invalid or private identity fields (%j)", (changes) => {
    expect(IotDeviceIdentitySchema.safeParse({ ...identity, ...changes }).success).toBe(false);
  });
});

describe("IoT readings", () => {
  it.each([
    reading,
    { ...reading, metric: "occupancy_count", value: 12 },
    { ...reading, metric: "energy_kwh", value: 1.5 },
    { ...reading, metric: "humidity_percent", value: 100 },
    { ...reading, metric: "co2_ppm", value: 0 },
    { ...reading, metric: "water_litres", value: 4.5 },
  ])("accepts sensor measurements", (value) => {
    expect(IotReadingSchema.parse(value)).toEqual(value);
  });

  it.each([
    { receivedAt: earlier },
    { metric: "humidity_percent", value: 101 },
    { metric: "humidity_percent", value: -1 },
    { metric: "occupancy_count", value: -1 },
    { metric: "occupancy_count", value: 1.5 },
    { metric: "co2_ppm", value: -1 },
    { metric: "energy_kwh", value: -1 },
    { metric: "water_litres", value: -1 },
    { personId: "person-1" },
    { latitude: 12.5 },
  ])("rejects invalid readings (%j)", (changes) => {
    expect(IotReadingSchema.safeParse({ ...reading, ...changes }).success).toBe(false);
  });
});

describe("IoT access events", () => {
  it.each([
    event,
    denied,
    { ...event, subjectKind: "visitor", subjectId: null, credential: "qr" },
    { ...denied, credential: "biometric_match", syncedAt: later },
    { ...event, credential: "pin", direction: "out" },
  ])("accepts valid online and offline access events", (value) => {
    expect(IotAccessEventSchema.parse(value)).toEqual(value);
  });

  it.each([
    { ...denied, deniedReason: null },
    { ...event, deniedReason: "not_permitted" },
    { ...event, subjectId: null },
    { ...event, syncedAt: null },
    { ...event, syncedAt: earlier },
    { ...event, clientId: "" },
    { ...event, credential: "biometric_match", template: "sample" },
    { ...event, credential: "biometric_match", image: "sample" },
    { ...event, credential: "biometric_match", score: 0.9 },
    { ...event, latitude: 12.5 },
  ])("rejects invalid events or private fields (%j)", (value) => {
    expect(IotAccessEventSchema.safeParse(value).success).toBe(false);
  });
});

it("requires anonymous subjects and server references on door lists", () => {
  const masked = { ...event, subjectId: null, clientId: event.id };
  expect(IotDoorEventSchema.safeParse(masked).success).toBe(true);
  expect(IotDoorEventSchema.safeParse({ ...masked, subjectId: "learner" }).success).toBe(false);
  expect(IotDoorEventSchema.safeParse({ ...masked, clientId: "machine-code" }).success).toBe(false);
});
describe("IoT energy meters", () => {
  it.each([
    meter,
    { ...meter, utility: "solar", unit: "kwh" },
    { ...meter, utility: "water", unit: "litres" },
    { ...meter, utility: "gas", unit: "m3", lastReadingAt: later },
  ])("accepts utility-specific units", (value) => {
    expect(IotEnergyMeterSchema.parse(value)).toEqual(value);
  });

  it.each([
    { utility: "water" },
    { utility: "gas", unit: "litres" },
    { utility: "solar", unit: "m3" },
    { latitude: 12.5 },
  ])("rejects invalid meters (%j)", (changes) => {
    expect(IotEnergyMeterSchema.safeParse({ ...meter, ...changes }).success).toBe(false);
  });
});

describe("IoT energy suggestions", () => {
  it.each([suggestion, accepted, { ...accepted, decision: "dismissed", estimatedSavingKwh: null }])(
    "accepts pending and human-decided suggestions",
    (value) => {
      expect(IotEnergySuggestionSchema.parse(value)).toEqual(value);
    },
  );

  it.each([
    { ...suggestion, meterIds: [meter.id, meter.id] },
    { ...suggestion, meterIds: [] },
    { ...suggestion, meterIds: Array.from({ length: 11 }, (_, i) => `meter-${i}`) },
    { ...accepted, decidedByStaffProfileId: null },
    { ...accepted, decidedAt: null },
    { ...accepted, decidedAt: earlier },
    { ...suggestion, decidedByStaffProfileId: "staff-1" },
    { ...suggestion, decidedAt: later },
    { ...suggestion, reasons: [] },
    { ...suggestion, reasons: [" "] },
    { ...suggestion, summary: "x".repeat(301) },
    { ...suggestion, estimatedSavingKwh: -1 },
    { ...suggestion, applyAutomatically: true },
  ])("rejects invalid suggestions (%j)", (value) => {
    expect(IotEnergySuggestionSchema.safeParse(value).success).toBe(false);
  });
});
