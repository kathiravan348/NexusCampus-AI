import { describe, expect, it } from "vitest";
import {
  IotAccessEventSchema,
  IotDeviceIdentitySchema,
  IotDeviceSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  IotReadingSchema,
} from "../../../contracts/src/iot";
import { EDGE_NODES } from "./edge-nodes";
import { TENANT } from "./ids";
import { IOT_DEVICE, IOT_EVENT, IOT_METER, IOT_READING, IOT_SUGGESTION } from "./ids-stage7-iot";
import { ROOMS } from "./ops-timetable";
import { ROLE_PROFILES } from "./role-profiles";
import {
  IOT_DEVICES,
  IOT_EVENTS,
  IOT_IDENTITIES,
  IOT_METERS,
  IOT_READINGS,
  IOT_SUGGESTIONS,
} from "./smart-campus";
import { STAGE7_ENTITLEMENTS } from "./stage7-access";
import { GATE_STAFF, VISITOR_PASSES } from "./visitors-gate";

const sets = [
  [IotDeviceSchema, IOT_DEVICES, IOT_DEVICE],
  [IotReadingSchema, IOT_READINGS, IOT_READING],
  [IotAccessEventSchema, IOT_EVENTS, IOT_EVENT],
  [IotEnergyMeterSchema, IOT_METERS, IOT_METER],
  [IotEnergySuggestionSchema, IOT_SUGGESTIONS, IOT_SUGGESTION],
] as const;
const all = [...sets.map(([, rows]) => rows), IOT_IDENTITIES];
const deviceOf = (id: string) => IOT_DEVICES.find((device) => device.id === id)!;
const covered = (values: readonly (string | null)[]) =>
  [...new Set(values.filter((value) => value !== null))].sort();
const METRICS: Record<string, readonly string[]> = {
  environment_sensor: ["temperature_c", "humidity_percent", "co2_ppm"],
  occupancy_counter: ["occupancy_count"],
};

function keys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value) ? [] : Object.keys(value);
  return [...own, ...Object.values(value).flatMap(keys)];
}

describe("M80 smart campus fixtures", () => {
  it("parses every row and uses unique declared ids", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps devices in entitled tenants, with their own rooms and Edge nodes", () => {
    for (const device of IOT_DEVICES) {
      expect([TENANT.riverside, TENANT.northbridge]).toContain(device.tenantId);
      const entitled = STAGE7_ENTITLEMENTS.find(
        (row) => row.tenantId === device.tenantId && row.moduleId === "M80",
      );
      expect(entitled?.enabled, device.id).toBe(true);
      if (device.edgeNodeId !== null) {
        const node = EDGE_NODES.find((row) => row.id === device.edgeNodeId);
        expect(node?.tenantId, device.id).toBe(device.tenantId);
      }
      if (device.facilityId !== null) {
        const room = ROOMS.find((row) => row.id === device.facilityId);
        expect(room?.tenantId, device.id).toBe(device.tenantId);
      }
    }
  });

  it("gives every installed device one identity and revokes the retired one", () => {
    const installed = IOT_DEVICES.filter((device) => device.status !== "pending");
    expect(IOT_IDENTITIES.map((row) => row.deviceId).sort()).toEqual(
      installed.map((device) => device.id).sort(),
    );
    for (const row of IOT_IDENTITIES) {
      expect(IotDeviceIdentitySchema.safeParse(row).error, row.deviceId).toBeUndefined();
      expect(row.certificateFingerprint).toMatch(/^(\d)\1{63}$/);
      expect(row.revokedAt, row.deviceId).toBe(deviceOf(row.deviceId).retiredAt);
    }
  });

  it("records only metrics that fit the device, while it was installed", () => {
    for (const row of IOT_READINGS) {
      const device = deviceOf(row.deviceId);
      const meter = IOT_METERS.find((item) => item.deviceId === device.id);
      const allowed = meter
        ? [meter.unit === "kwh" ? "energy_kwh" : "water_litres"]
        : METRICS[device.kind];
      expect(allowed, row.id).toContain(row.metric);
      expect(device.installedAt, row.id).not.toBeNull();
      expect(Date.parse(row.recordedAt)).toBeGreaterThanOrEqual(Date.parse(device.installedAt!));
      if (device.retiredAt !== null) {
        expect(Date.parse(row.recordedAt)).toBeLessThan(Date.parse(device.retiredAt));
      }
    }
    expect(IOT_READINGS.some((row) => row.metric === "temperature_c" && row.value < 0)).toBe(true);
    expect(covered(IOT_READINGS.map((row) => row.metric))).toHaveLength(6);
    for (const meter of IOT_METERS) {
      const times = IOT_READINGS.filter((row) => row.deviceId === meter.deviceId).map(
        (row) => row.recordedAt,
      );
      expect(Date.parse(meter.lastReadingAt!), meter.id).toBe(
        Math.max(...times.map((time) => Date.parse(time))),
      );
      expect(deviceOf(meter.deviceId).tenantId).toBe(meter.tenantId);
    }
  });

  it("keeps access events on readers, with subjects of the same tenant", () => {
    for (const row of IOT_EVENTS) {
      const device = deviceOf(row.deviceId);
      expect([device.kind, device.tenantId], row.id).toEqual(["access_reader", row.tenantId]);
      if (row.credential === "biometric_match") expect(row.subjectKind, row.id).toBe("staff");
      if (row.subjectId === null) {
        expect(row.outcome, row.id).toBe("denied");
        continue;
      }
      const subject =
        row.subjectKind === "visitor"
          ? VISITOR_PASSES.find((pass) => pass.id === row.subjectId)
          : ROLE_PROFILES.find(
              (profile) => profile.id === row.subjectId && profile.kind === row.subjectKind,
            );
      expect(subject?.tenantId, row.id).toBe(row.tenantId);
    }
    const taps = IOT_EVENTS.map((row) => `${row.deviceId}:${row.clientId}`);
    expect(new Set(taps).size).toBe(taps.length);
    const offline = IOT_EVENTS.filter((row) => row.recordedOffline);
    expect(offline.map((row) => row.syncedAt === null).sort()).toEqual([false, true]);
  });

  it("covers every status, kind, credential, subject, reason and action", () => {
    expect(covered(IOT_DEVICES.map((row) => row.kind))).toHaveLength(4);
    expect(covered(IOT_DEVICES.map((row) => row.status))).toHaveLength(4);
    expect(covered(IOT_EVENTS.map((row) => row.direction))).toEqual(["in", "out"]);
    expect(covered(IOT_EVENTS.map((row) => row.outcome))).toEqual(["denied", "granted"]);
    expect(covered(IOT_EVENTS.map((row) => row.credential))).toHaveLength(4);
    expect(covered(IOT_EVENTS.map((row) => row.subjectKind))).toHaveLength(4);
    expect(covered(IOT_EVENTS.map((row) => row.deniedReason))).toHaveLength(4);
    expect(covered(IOT_SUGGESTIONS.map((row) => row.action))).toHaveLength(3);
    expect(covered(IOT_SUGGESTIONS.map((row) => row.decision))).toHaveLength(3);
  });

  it("holds no biometric data, key material or person in sensor rows", () => {
    for (const row of IOT_SUGGESTIONS) {
      expect(row.meterIds).toEqual([IOT_METER.rvElectricity]);
      expect([null, GATE_STAFF.rvLead]).toContain(row.decidedByStaffProfileId);
    }
    for (const key of keys([IOT_READINGS, IOT_SUGGESTIONS])) {
      expect(key).not.toMatch(/(personId|learnerId|subjectId)$/i);
    }
    for (const key of ["template", "image", "score", "secret", "token", "privateKey"]) {
      expect(keys(all)).not.toContain(key);
    }
    expect(JSON.stringify(all)).not.toMatch(/openbao|vault/i);
  });
});
