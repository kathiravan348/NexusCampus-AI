import type {
  IotAccessEvent,
  IotDevice,
  IotDeviceIdentity,
  IotEnergyMeter,
  IotEnergySuggestion,
  IotReading,
} from "../../../contracts/src/iot";
import { PERSON, TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import { VISITOR_PASS } from "./ids-stage6-gate";
import { EDGE_NODE } from "./ids-stage7-edge";
import { IOT_DEVICE, IOT_EVENT, IOT_METER, IOT_READING, IOT_SUGGESTION } from "./ids-stage7-iot";
import { GATE_STAFF, learnerProfileOf } from "./visitors-gate";

const createdAt = "2026-12-14T09:00:00Z";
const installedAt = "2026-12-15T09:00:00Z";
const retiredAt = "2026-12-20T09:00:00Z";

const rvDevice = {
  tenantId: TENANT.riverside,
  providerKey: "demo_iot",
  edgeNodeId: null,
  facilityId: null,
  status: "active",
  installedAt,
  retiredAt: null,
  createdAt,
} as const;
const nbDevice = { ...rvDevice, tenantId: TENANT.northbridge } as const;

/** Names are places, never people. */
export const IOT_DEVICES: readonly IotDevice[] = [
  {
    ...rvDevice,
    id: IOT_DEVICE.rvGateReader,
    name: "North gate reader",
    kind: "access_reader",
    externalId: "demo-reader-1",
    edgeNodeId: EDGE_NODE.rvNorth,
  },
  {
    ...rvDevice,
    id: IOT_DEVICE.rvRoomSensor,
    name: "Classroom air sensor",
    kind: "environment_sensor",
    externalId: "demo-sensor-1",
    facilityId: ROOM.rvNorth[0],
  },
  {
    ...rvDevice,
    id: IOT_DEVICE.rvHallCounter,
    name: "Hall occupancy counter",
    kind: "occupancy_counter",
    externalId: "demo-counter-1",
    facilityId: ROOM.rvNorth[1],
    status: "faulty",
  },
  {
    ...rvDevice,
    id: IOT_DEVICE.rvElectricity,
    name: "Main electricity meter",
    kind: "energy_meter",
    externalId: "demo-meter-1",
  },
  {
    ...rvDevice,
    id: IOT_DEVICE.rvWater,
    name: "Main water meter",
    kind: "energy_meter",
    externalId: "demo-meter-2",
  },
  {
    ...rvDevice,
    id: IOT_DEVICE.rvOldSensor,
    name: "Cold store sensor",
    kind: "environment_sensor",
    externalId: "demo-sensor-0",
    status: "retired",
    retiredAt,
  },
  {
    ...nbDevice,
    id: IOT_DEVICE.nbGateReader,
    name: "Library door reader",
    kind: "access_reader",
    externalId: "demo-reader-2",
    edgeNodeId: EDGE_NODE.northbridge,
    facilityId: ROOM.nb[0],
  },
  {
    ...nbDevice,
    id: IOT_DEVICE.nbLabSensor,
    name: "Laboratory air sensor",
    kind: "environment_sensor",
    externalId: "demo-sensor-2",
    facilityId: ROOM.nb[1],
    status: "pending",
    installedAt: null,
  },
];

/** The private key never appears here. The fingerprints are obvious filler. */
export const IOT_IDENTITIES: readonly IotDeviceIdentity[] = IOT_DEVICES.filter(
  (device) => device.status !== "pending",
).map((device, index) => ({
  deviceId: device.id,
  certificateFingerprint: `${index + 1}`.repeat(64),
  issuedAt: installedAt,
  expiresAt: "2027-12-15T09:00:00Z",
  revokedAt: device.retiredAt,
}));

/** `at` is a UTC hour such as `21T08`; the row arrives five seconds after it was recorded. */
const reading = (
  key: keyof typeof IOT_READING,
  device: keyof typeof IOT_DEVICE,
  metric: IotReading["metric"],
  value: number,
  at: string,
): IotReading => ({
  id: IOT_READING[key],
  deviceId: IOT_DEVICE[device],
  metric,
  value,
  recordedAt: `2026-12-${at}:00:00Z`,
  receivedAt: `2026-12-${at}:00:05Z`,
});

/** Sensor values and counts only: no row can name a person (D216 rule 9). */
export const IOT_READINGS: readonly IotReading[] = [
  reading("rvRoomTemperature", "rvRoomSensor", "temperature_c", 21.4, "21T04"),
  reading("rvRoomHumidity", "rvRoomSensor", "humidity_percent", 48, "21T04"),
  reading("rvRoomCo2", "rvRoomSensor", "co2_ppm", 640, "21T04"),
  reading("rvRoomCo2Later", "rvRoomSensor", "co2_ppm", 1180, "21T06"),
  reading("rvHallMorning", "rvHallCounter", "occupancy_count", 0, "21T03"),
  reading("rvHallNoon", "rvHallCounter", "occupancy_count", 86, "21T06"),
  reading("rvElectricityFirst", "rvElectricity", "energy_kwh", 18_240.5, "19T18"),
  reading("rvElectricitySecond", "rvElectricity", "energy_kwh", 18_512.25, "20T18"),
  reading("rvElectricityThird", "rvElectricity", "energy_kwh", 18_598, "21T18"),
  reading("rvWaterFirst", "rvWater", "water_litres", 402_100, "20T18"),
  reading("rvWaterSecond", "rvWater", "water_litres", 409_850, "21T18"),
  reading("rvOldTemperature", "rvOldSensor", "temperature_c", -2.5, "19T18"),
];

const rvEvent = {
  tenantId: TENANT.riverside,
  deviceId: IOT_DEVICE.rvGateReader,
  direction: "in",
  outcome: "granted",
  deniedReason: null,
} as const;
const nbEvent = {
  tenantId: TENANT.northbridge,
  deviceId: IOT_DEVICE.nbGateReader,
  direction: "in",
  credential: "card",
  outcome: "denied",
} as const;
const subject = (subjectKind: IotAccessEvent["subjectKind"], subjectId: string | null) => ({
  subjectKind,
  subjectId,
});
const onlineAt = (at: string) => ({
  occurredAt: `2026-12-${at}:00Z`,
  recordedOffline: false,
  syncedAt: `2026-12-${at}:02Z`,
});

/** `biometric_match` is the reader's yes/no only, and staff only: never a learner. */
export const IOT_EVENTS: readonly IotAccessEvent[] = [
  {
    ...rvEvent,
    id: IOT_EVENT.rvStaffIn,
    clientId: "demo-tap-1",
    ...subject("staff", GATE_STAFF.rv),
    credential: "biometric_match",
    ...onlineAt("21T02:30"),
  },
  {
    ...rvEvent,
    id: IOT_EVENT.rvLearnerOut,
    clientId: "demo-tap-2",
    direction: "out",
    ...subject("learner", learnerProfileOf(PERSON.rvMia)),
    credential: "card",
    ...onlineAt("21T09:45"),
  },
  {
    ...rvEvent,
    id: IOT_EVENT.rvVisitorIn,
    clientId: "demo-tap-3",
    ...subject("visitor", VISITOR_PASS.rvContractor),
    credential: "qr",
    ...onlineAt("21T05:00"),
  },
  {
    ...rvEvent,
    id: IOT_EVENT.rvVehicleDenied,
    clientId: "demo-tap-4",
    ...subject("vehicle", null),
    credential: "pin",
    outcome: "denied",
    deniedReason: "not_permitted",
    occurredAt: "2026-12-22T05:40:00Z",
    recordedOffline: true,
    syncedAt: null,
  },
  {
    ...nbEvent,
    id: IOT_EVENT.nbLateDenied,
    clientId: "demo-tap-1",
    ...subject("staff", GATE_STAFF.nb),
    deniedReason: "out_of_hours",
    ...onlineAt("21T04:10"),
  },
  {
    ...nbEvent,
    id: IOT_EVENT.nbUnknownCard,
    clientId: "demo-tap-2",
    ...subject("visitor", null),
    deniedReason: "unknown_card",
    ...onlineAt("21T15:20"),
  },
  {
    ...nbEvent,
    id: IOT_EVENT.nbBlockedCard,
    clientId: "demo-tap-3",
    ...subject("visitor", VISITOR_PASS.nbOfficialInside),
    deniedReason: "card_blocked",
    occurredAt: "2026-12-21T16:00:00Z",
    recordedOffline: true,
    syncedAt: "2026-12-21T18:30:00Z",
  },
];

const meter = (
  key: keyof typeof IOT_METER,
  utility: IotEnergyMeter["utility"],
  unit: IotEnergyMeter["unit"],
): IotEnergyMeter => ({
  id: IOT_METER[key],
  tenantId: TENANT.riverside,
  deviceId: IOT_DEVICE[key],
  utility,
  unit,
  facilityId: null,
  lastReadingAt: "2026-12-21T18:00:00Z",
});

export const IOT_METERS: readonly IotEnergyMeter[] = [
  meter("rvElectricity", "electricity", "kwh"),
  meter("rvWater", "water", "litres"),
];

const suggestion = {
  tenantId: TENANT.riverside,
  meterIds: [IOT_METER.rvElectricity],
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-21T20:00:00Z",
};
const decided = {
  decidedByStaffProfileId: GATE_STAFF.rvLead,
  decidedAt: "2026-12-22T04:00:00Z",
};

/** AI suggestions: accepting one never changes a device by itself (D216 rule 2). */
export const IOT_SUGGESTIONS: readonly IotEnergySuggestion[] = [
  {
    ...suggestion,
    id: IOT_SUGGESTION.pending,
    action: "schedule_change",
    summary: "Start the hall ventilation one hour later on days without a morning booking.",
    estimatedSavingKwh: 42,
    reasons: ["The timetable shows no hall booking before 10:00 on three days a week."],
    decision: "pending",
  },
  {
    ...suggestion,
    ...decided,
    id: IOT_SUGGESTION.accepted,
    action: "maintenance_check",
    summary: "Check the cooling unit on the main circuit.",
    estimatedSavingKwh: null,
    reasons: ["Readings on 20 December were far higher than on the next day."],
    decision: "accepted",
  },
  {
    ...suggestion,
    ...decided,
    id: IOT_SUGGESTION.dismissed,
    action: "setpoint_change",
    summary: "Raise the cooling setpoint by one degree after classes.",
    estimatedSavingKwh: 18.5,
    reasons: ["Readings stay high for two hours after the last class."],
    decision: "dismissed",
  },
];
