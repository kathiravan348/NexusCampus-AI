import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { GateDirectionSchema, GateSubjectKindSchema } from "./visitors";
import { AccessDeniedReasonSchema } from "./wallet";

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const IotDeviceKindSchema = z.enum([
  "access_reader",
  "environment_sensor",
  "occupancy_counter",
  "energy_meter",
]);
export type IotDeviceKind = z.infer<typeof IotDeviceKindSchema>;

/** Provider-neutral device metadata (D216 rule 6), with no position or person field. */
export const IotDeviceSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    kind: IotDeviceKindSchema,
    providerKey: z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/),
    externalId: trimmed(120),
    edgeNodeId: IdSchema.nullable(),
    facilityId: IdSchema.nullable(),
    status: z.enum(["pending", "active", "faulty", "retired"]),
    installedAt: UtcDateTimeSchema.nullable(),
    retiredAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((device) => device.kind !== "access_reader" || device.edgeNodeId !== null, {
    message: "Access readers require an Edge node",
    path: ["edgeNodeId"],
  })
  .refine((device) => (device.installedAt !== null) === (device.status !== "pending"), {
    message: "installedAt is set iff the device is not pending",
    path: ["installedAt"],
  })
  .refine((device) => (device.retiredAt !== null) === (device.status === "retired"), {
    message: "retiredAt is set iff retired",
    path: ["retiredAt"],
  })
  .refine(
    (device) =>
      device.retiredAt === null ||
      (device.installedAt !== null &&
        Date.parse(device.retiredAt) >= Date.parse(device.installedAt)),
    { message: "retiredAt must be at or after installedAt", path: ["retiredAt"] },
  );
export type IotDevice = z.infer<typeof IotDeviceSchema>;

/** Private keys live only in OpenBao. No key, secret or OpenBao path appears in the contracts. */
export const IotDeviceIdentitySchema = z
  .strictObject({
    deviceId: IdSchema,
    certificateFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    issuedAt: UtcDateTimeSchema,
    expiresAt: UtcDateTimeSchema,
    revokedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (identity) => {
      const lifetime = Date.parse(identity.expiresAt) - Date.parse(identity.issuedAt);
      return lifetime > 0 && lifetime <= 400 * 24 * 60 * 60 * 1000;
    },
    { message: "Identity expires within 400 days of issue", path: ["expiresAt"] },
  )
  .refine(
    (identity) =>
      identity.revokedAt === null ||
      Date.parse(identity.revokedAt) >= Date.parse(identity.issuedAt),
    { message: "revokedAt must be at or after issuedAt", path: ["revokedAt"] },
  );
export type IotDeviceIdentity = z.infer<typeof IotDeviceIdentitySchema>;

/** Sensor readings and counts only, never a person id (D216 rule 9). */
export const IotReadingSchema = z
  .strictObject({
    id: IdSchema,
    deviceId: IdSchema,
    metric: z.enum([
      "temperature_c",
      "humidity_percent",
      "co2_ppm",
      "occupancy_count",
      "energy_kwh",
      "water_litres",
    ]),
    value: z.number(),
    recordedAt: UtcDateTimeSchema,
    receivedAt: UtcDateTimeSchema,
  })
  .refine((reading) => Date.parse(reading.receivedAt) >= Date.parse(reading.recordedAt), {
    message: "receivedAt must be at or after recordedAt",
    path: ["receivedAt"],
  })
  .refine((reading) => reading.metric === "temperature_c" || reading.value >= 0, {
    message: "Reading must be non-negative except for temperature",
    path: ["value"],
  })
  .refine((reading) => reading.metric !== "humidity_percent" || reading.value <= 100, {
    message: "Humidity must be at most 100 percent",
    path: ["value"],
  })
  .refine((reading) => reading.metric !== "occupancy_count" || Number.isInteger(reading.value), {
    message: "Occupancy must be an integer",
    path: ["value"],
  });
export type IotReading = z.infer<typeof IotReadingSchema>;

/**
 * Append-only L3 access event following the M60 gate rules. A person releases a child.
 * biometric_match carries the device's yes/no result only; templates, images and scores stay on it.
 */
export const IotAccessEventSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    deviceId: IdSchema,
    clientId: IdSchema,
    direction: GateDirectionSchema,
    subjectKind: GateSubjectKindSchema,
    subjectId: IdSchema.nullable(),
    credential: z.enum(["card", "qr", "pin", "biometric_match"]),
    outcome: z.enum(["granted", "denied"]),
    deniedReason: AccessDeniedReasonSchema.nullable(),
    occurredAt: UtcDateTimeSchema,
    recordedOffline: z.boolean(),
    syncedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (event) =>
      event.outcome !== "granted" || event.subjectKind === "visitor" || event.subjectId !== null,
    { message: "Granted non-visitor events require subjectId", path: ["subjectId"] },
  )
  .refine((event) => (event.deniedReason !== null) === (event.outcome === "denied"), {
    message: "deniedReason is set iff denied",
    path: ["deniedReason"],
  })
  .refine((event) => event.recordedOffline || event.syncedAt !== null, {
    message: "Online events require syncedAt",
    path: ["syncedAt"],
  })
  .refine(
    (event) =>
      event.syncedAt === null || Date.parse(event.syncedAt) >= Date.parse(event.occurredAt),
    { message: "syncedAt must be at or after occurredAt", path: ["syncedAt"] },
  );
export type IotAccessEvent = z.infer<typeof IotAccessEventSchema>;

/** Public list never exposes the stored subject or the reader's own identifier. */
export const IotDoorEventSchema = z
  .strictObject({ ...IotAccessEventSchema.shape, subjectId: z.null() })
  .refine(
    (e) =>
      e.clientId === e.id &&
      (e.deniedReason !== null) === (e.outcome === "denied") &&
      (e.recordedOffline || e.syncedAt !== null) &&
      (e.syncedAt === null || Date.parse(e.syncedAt) >= Date.parse(e.occurredAt)),
  );

const utilityUnits = { electricity: "kwh", water: "litres", gas: "m3", solar: "kwh" } as const;

export const IotEnergyMeterSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    deviceId: IdSchema,
    utility: z.enum(["electricity", "water", "gas", "solar"]),
    unit: z.enum(["kwh", "litres", "m3"]),
    facilityId: IdSchema.nullable(),
    lastReadingAt: UtcDateTimeSchema.nullable(),
  })
  .refine((meter) => meter.unit === utilityUnits[meter.utility], {
    message: "Meter unit must match the utility",
    path: ["unit"],
  });
export type IotEnergyMeter = z.infer<typeof IotEnergyMeterSchema>;

/** AI suggestion only; accepting never changes a device by itself (D216 rule 2). */
export const IotEnergySuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    meterIds: z.array(IdSchema).min(1).max(10),
    action: z.enum(["schedule_change", "setpoint_change", "maintenance_check"]),
    summary: trimmed(300),
    estimatedSavingKwh: z.number().min(0).nullable(),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: z.enum(["pending", "accepted", "dismissed"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((suggestion) => unique(suggestion.meterIds), {
    message: "Meter ids must be unique",
    path: ["meterIds"],
  })
  .refine(
    (suggestion) =>
      (suggestion.decidedByStaffProfileId !== null) === (suggestion.decision !== "pending"),
    { message: "Decider is set iff decided", path: ["decidedByStaffProfileId"] },
  )
  .refine((suggestion) => (suggestion.decidedAt !== null) === (suggestion.decision !== "pending"), {
    message: "decidedAt is set iff decided",
    path: ["decidedAt"],
  })
  .refine(
    (suggestion) =>
      suggestion.decidedAt === null ||
      Date.parse(suggestion.decidedAt) >= Date.parse(suggestion.createdAt),
    { message: "decidedAt must be at or after createdAt", path: ["decidedAt"] },
  );
export type IotEnergySuggestion = z.infer<typeof IotEnergySuggestionSchema>;

/** A new device. The server gives its provider and state; a reader works through a campus server (D277). */
export const IotDeviceInputSchema = z
  .strictObject({
    name: NameSchema.max(100),
    kind: IotDeviceKindSchema,
    externalId: trimmed(120),
    edgeNodeId: IdSchema.nullable(),
    utility: IotEnergyMeterSchema.shape.utility.nullable(),
  })
  .refine((device) => (device.kind === "access_reader") === (device.edgeNodeId !== null), {
    message: "Exactly a door reader names a campus server",
    path: ["edgeNodeId"],
  })
  .refine((device) => (device.kind === "energy_meter") === (device.utility !== null), {
    message: "Exactly a meter says what it measures",
    path: ["utility"],
  });
export type IotDeviceInput = z.infer<typeof IotDeviceInputSchema>;

export const IotDeviceNameInputSchema = z.strictObject({ name: NameSchema.max(100) });
export type IotDeviceNameInput = z.infer<typeof IotDeviceNameInputSchema>;

/** A campus server that a door reader can work through. */
export const IotEdgeNodeOptionSchema = z.strictObject({ id: IdSchema, name: NameSchema });
export type IotEdgeNodeOption = z.infer<typeof IotEdgeNodeOptionSchema>;

export const IotEnergyDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "dismissed"]),
});
export type IotEnergyDecisionInput = z.infer<typeof IotEnergyDecisionInputSchema>;

/** The unit that a meter counts in follows from what it measures. */
export const iotUtilityUnit = (utility: IotEnergyMeter["utility"]) => utilityUnits[utility];
