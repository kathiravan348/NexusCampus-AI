import {
  IotDoorEventSchema,
  IotDeviceIdentitySchema,
  IotDeviceKindSchema,
  IotDeviceSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  IotReadingSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { visibleDoor } from "./reader-results";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M80 smart campus read handlers (NEX-761, D216 rule 9, D246). Access events need their own right and cannot be
 * searched by person. Readings and identities carry no tenant id, so they are limited through the tenant's own devices.
 */

const DEVICES = {
  module: "M80",
  permission: ["m80.devices.read", "m80.devices.manage", "m80.access.read", "m80.energy.decide"],
} as const;
const READINGS = {
  module: "M80",
  permission: ["m80.devices.read", "m80.devices.manage", "m80.energy.decide"],
} as const;
const IDENTITIES = { module: "M80", permission: "m80.devices.manage" } as const;
const ACCESS = { module: "M80", permission: "m80.access.read" } as const;
const ENERGY = { module: "M80", permission: "m80.energy.decide" } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** The device ids a request may read: the tenant's own, or the one named in the query (any other → 404). */
function deviceIds(ctx: RouteContext): ReadonlySet<string> {
  const own = new Set(ofTenant(mockDb.iotDevices, ctx.viewer.tenantId).map((row) => row.id));
  const id = param(ctx.url, "deviceId");
  if (id === null) return own;
  if (!own.has(id)) throw new ApiFailure("not_found");
  return new Set([id]);
}

export const m80Handlers = [
  get("/iot-devices", DEVICES, (ctx) => {
    const kind = oneOf(ctx.url, "kind", IotDeviceKindSchema.options);
    const status = oneOf(ctx.url, "status", IotDeviceSchema.shape.status.options);
    const rows = ofTenant(mockDb.iotDevices, ctx.viewer.tenantId).filter(
      (row) => (kind === null || row.kind === kind) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(IotDeviceSchema));
  }),
  get("/iot-device-identities", IDENTITIES, (ctx) => {
    const ids = deviceIds(ctx);
    const rows = mockDb.iotIdentities.filter((row) => ids.has(row.deviceId));
    return list(ctx, rows, pageSchema(IotDeviceIdentitySchema));
  }),
  get("/iot-readings", READINGS, (ctx) => {
    const ids = deviceIds(ctx);
    const metric = oneOf(ctx.url, "metric", IotReadingSchema.shape.metric.options);
    const rows = mockDb.iotReadings
      .filter((row) => ids.has(row.deviceId) && (metric === null || row.metric === metric))
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
    return list(ctx, rows, pageSchema(IotReadingSchema));
  }),
  get("/iot-energy-meters", READINGS, (ctx) =>
    list(ctx, ofTenant(mockDb.iotMeters, ctx.viewer.tenantId), pageSchema(IotEnergyMeterSchema)),
  ),
  get("/iot-access-events", ACCESS, (ctx) => {
    if (ctx.url.searchParams.has("subjectId")) {
      throw new ApiFailure("invalid_request", [
        { path: "subjectId", message: "Access events cannot be searched by person" },
      ]);
    }
    const ids = deviceIds(ctx);
    const outcome = oneOf(ctx.url, "outcome", IotDoorEventSchema.shape.outcome.options);
    const rows = ofTenant(mockDb.iotAccessEvents, ctx.viewer.tenantId)
      .filter(visibleDoor)
      .filter((row) => ids.has(row.deviceId) && (outcome === null || row.outcome === outcome))
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
    return list(
      ctx,
      rows.map((r) => ({ ...r, subjectId: null, clientId: r.id })),
      pageSchema(IotDoorEventSchema),
    );
  }),
  get("/iot-energy-suggestions", ENERGY, (ctx) => {
    const decision = oneOf(ctx.url, "decision", IotEnergySuggestionSchema.shape.decision.options);
    const rows = ofTenant(mockDb.iotSuggestions, ctx.viewer.tenantId).filter(
      (row) => decision === null || row.decision === decision,
    );
    return list(ctx, rows, pageSchema(IotEnergySuggestionSchema));
  }),
];
