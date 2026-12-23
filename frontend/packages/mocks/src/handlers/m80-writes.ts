import {
  IotDeviceIdentitySchema,
  IotDeviceInputSchema,
  IotDeviceNameInputSchema,
  IotDeviceSchema,
  IotEdgeNodeOptionSchema,
  IotEnergyDecisionInputSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  iotUtilityUnit,
  type IotDevice,
} from "@nexus/contracts";
import { z } from "zod";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow, type OnlineWriteResult } from "./online-write";
import { get, ok } from "./route";
import { newId } from "./write";

/**
 * M80 devices, certificates and energy ideas (NEX-771, D277). A certificate answers with its dates and fingerprint;
 * the key never leaves the device and OpenBao. No route here touches a door event.
 */
const MANAGE = { module: "M80", permission: "m80.devices.manage" } as const;
const ENERGY = { module: "M80", permission: "m80.energy.decide" } as const;

const YEAR = 365 * 24 * 60 * 60 * 1000;
const PROVIDER = "demo_iot";

/** Filler in the shape of a fingerprint; the real one comes with the certificate from OpenBao. */
const newFingerprint = () =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "").toLowerCase();

/** Campus servers that joined and are not retired: only these can carry a door reader. */
const serversInUse = (viewer: Viewer) =>
  ofTenant(mockDb.edgeNodes, viewer.tenantId).filter(
    (node) => node.status !== "enrolling" && node.status !== "retired",
  );

const isLive = (deviceId: string) => (row: { deviceId: string; revokedAt: string | null }) =>
  row.deviceId === deviceId && row.revokedAt === null;

function withdrawCertificates(deviceId: string, now: string): void {
  const live = isLive(deviceId);
  mockDb.iotIdentities = mockDb.iotIdentities.map((row) =>
    live(row) ? { ...row, revokedAt: now } : row,
  );
}

function changeDevice(
  row: IotDevice,
  fields: readonly string[],
  also: () => void = () => undefined,
): OnlineWriteResult {
  return {
    row,
    targetType: "iotDevice",
    fields,
    apply: () => {
      mockDb.iotDevices = replaceRow(mockDb.iotDevices, row);
      also();
    },
  };
}

export const m80WriteHandlers = [
  get("/iot-edge-nodes", MANAGE, ({ viewer }) =>
    ok(
      z.array(IotEdgeNodeOptionSchema),
      serversInUse(viewer).map(({ id, name }) => ({ id, name })),
    ),
  ),
  onlineWrite("post", "/iot-devices", MANAGE, ({ viewer, now, input }) => {
    const { utility, ...values } = input(IotDeviceInputSchema);
    if (
      values.edgeNodeId !== null &&
      !serversInUse(viewer).some((node) => node.id === values.edgeNodeId)
    ) {
      throw new ApiFailure("invalid_request", [{ path: "edgeNodeId", message: "Invalid value" }]);
    }
    const known = ofTenant(mockDb.iotDevices, viewer.tenantId);
    if (known.some((device) => device.externalId === values.externalId)) {
      throw new ApiFailure("conflict");
    }
    const row = IotDeviceSchema.parse({
      ...values,
      id: newId("iot-device"),
      tenantId: viewer.tenantId,
      providerKey: PROVIDER,
      facilityId: null,
      status: "pending",
      installedAt: null,
      retiredAt: null,
      createdAt: now,
    });
    const meter =
      utility === null
        ? null
        : IotEnergyMeterSchema.parse({
            id: newId("iot-meter"),
            tenantId: viewer.tenantId,
            deviceId: row.id,
            utility,
            unit: iotUtilityUnit(utility),
            facilityId: null,
            lastReadingAt: null,
          });
    return {
      row,
      status: 201,
      targetType: "iotDevice",
      fields: ["name", "kind", "externalId", "edgeNodeId", ...(meter ? ["utility"] : [])],
      apply: () => {
        mockDb.iotDevices.push(row);
        if (meter) mockDb.iotMeters.push(meter);
      },
    };
  }),
  onlineWrite("patch", "/iot-devices/:id", MANAGE, ({ viewer, id, input }) => {
    const { name } = input(IotDeviceNameInputSchema);
    const old = ownRow(mockDb.iotDevices, viewer, id);
    if (old.status === "retired") throw new ApiFailure("conflict");
    return changeDevice(IotDeviceSchema.parse({ ...old, name }), ["name"]);
  }),
  onlineWrite("delete", "/iot-devices/:id", MANAGE, ({ viewer, id }) => {
    const row = ownRow(mockDb.iotDevices, viewer, id);
    if (row.status !== "pending") throw new ApiFailure("conflict");
    return {
      row,
      targetType: "iotDevice",
      fields: ["removed"],
      apply: () => {
        mockDb.iotDevices = mockDb.iotDevices.filter((device) => device.id !== id);
        mockDb.iotMeters = mockDb.iotMeters.filter((meter) => meter.deviceId !== id);
      },
    };
  }),
  onlineWrite("post", "/iot-devices/:id/certificate", MANAGE, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.iotDevices, viewer, id);
    if (old.status === "retired") throw new ApiFailure("conflict");
    const identity = IotDeviceIdentitySchema.parse({
      deviceId: id,
      certificateFingerprint: newFingerprint(),
      issuedAt: now,
      expiresAt: new Date(Date.parse(now) + YEAR).toISOString(),
      revokedAt: null,
    });
    const first = old.status === "pending";
    const row = first ? IotDeviceSchema.parse({ ...old, status: "active", installedAt: now }) : old;
    return {
      ...changeDevice(row, ["certificate", ...(first ? ["status", "installedAt"] : [])], () => {
        withdrawCertificates(id, now);
        mockDb.iotIdentities.push(identity);
      }),
      status: 201,
      body: identity,
    };
  }),
  onlineWrite("post", "/iot-devices/:id/certificate/withdraw", MANAGE, ({ viewer, id, now }) => {
    const row = ownRow(mockDb.iotDevices, viewer, id);
    const live = mockDb.iotIdentities.find(isLive(id));
    if (!live) throw new ApiFailure("conflict");
    return {
      ...changeDevice(row, ["certificate"], () => withdrawCertificates(id, now)),
      body: IotDeviceIdentitySchema.parse({ ...live, revokedAt: now }),
    };
  }),
  onlineWrite("post", "/iot-devices/:id/retire", MANAGE, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.iotDevices, viewer, id);
    if (old.status === "pending" || old.status === "retired") throw new ApiFailure("conflict");
    return changeDevice(
      IotDeviceSchema.parse({ ...old, status: "retired", retiredAt: now }),
      ["status", "retiredAt", "certificate"],
      () => withdrawCertificates(id, now),
    );
  }),
  onlineWrite("post", "/iot-energy-suggestions/:id/decision", ENERGY, (ctx) => {
    const { decision } = ctx.input(IotEnergyDecisionInputSchema);
    const old = ownRow(mockDb.iotSuggestions, ctx.viewer, ctx.id);
    if (old.decision !== "pending") throw new ApiFailure("conflict");
    const row = IotEnergySuggestionSchema.parse({
      ...old,
      decision,
      decidedByStaffProfileId: ctx.staffId,
      decidedAt: ctx.now,
    });
    return {
      row,
      targetType: "iotEnergySuggestion",
      fields: ["decision", "decidedByStaffProfileId", "decidedAt"],
      apply: () => {
        mockDb.iotSuggestions = replaceRow(mockDb.iotSuggestions, row);
      },
    };
  }),
];
