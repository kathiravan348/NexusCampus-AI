import {
  pageSchema,
  ReaderCandidateSchema,
  DoorRetentionInputSchema,
  DoorRetentionSchema,
  ReaderLinkSchema,
  ReaderLinkInputSchema,
  ReaderScanSchema,
  type ReaderLinkInput,
  type IotDevice,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { get, list, found, ok } from "./route";
import { onlineWrite, ownRow } from "./online-write";
import { allowedAt } from "./m02Granting";
import { newId } from "./write";
const manage = { module: "M80", permission: "m80.devices.manage" } as const;
const supervise = { module: "M80", permission: "m80.reader.supervise" } as const;
export const assigned = new WeakMap<IotDevice, (ReaderLinkInput & { id: string })[]>();
function people(v: Viewer) {
  if (!v.permissions.has(supervise.permission)) throw new ApiFailure("forbidden");
  const day = tenantDate(v.tenantId);
  return ofTenant(mockDb.roleProfiles, v.tenantId)
    .filter(
      (p) =>
        p.status === "active" &&
        ["staff", "learner"].includes(p.kind) &&
        p.effectiveFrom <= day &&
        (!p.effectiveTo || p.effectiveTo >= day) &&
        [manage.permission, supervise.permission].every((right) =>
          allowedAt(v, right, p.institutionId, p.campusId),
        ),
    )
    .map((p) =>
      ReaderCandidateSchema.parse({
        profileId: p.id,
        kind: p.kind,
        name: ownRow(mockDb.people, v, p.personId).legalName,
      }),
    );
}
const rules = new WeakMap<object, Map<string, number>>();
function settings(tenant: string) {
  const key = mockDb.iotAccessEvents;
  let map = rules.get(key);
  if (!map) {
    map = new Map();
    rules.set(key, map);
  }
  return { map, key: (eventId: string | null) => JSON.stringify([tenant, eventId]) };
}
export function visibleDoor(event: { tenantId: string; id: string; occurredAt: string }) {
  const { map, key } = settings(event.tenantId);
  const days = map.get(key(event.id));
  return !days || Date.parse(event.occurredAt) + days * 86400000 > Date.now();
}
export const readerHandlers = [
  get("/door-retention", manage, (ctx) => {
    const { map, key } = settings(ctx.viewer.tenantId);
    return ok(DoorRetentionSchema, { days: map.get(key(null)) ?? null });
  }),
  onlineWrite("post", "/door-retention", manage, ({ viewer, input }) => {
    if (!viewer.permissions.has("m80.access.read")) throw new ApiFailure("forbidden");
    const { days, eventId } = input(DoorRetentionInputSchema);
    if (eventId && !visibleDoor(ownRow(mockDb.iotAccessEvents, viewer, eventId)))
      throw new ApiFailure("not_found");
    const { map, key } = settings(viewer.tenantId);
    return {
      row: { id: newId("ret") },
      targetType: "doorRetention",
      fields: ["eventId", "days"],
      body: { days },
      apply: () => map.set(key(eventId), days),
    };
  }),
  get("/attendance-reader-people", manage, (ctx) =>
    list(ctx, people(ctx.viewer), pageSchema(ReaderCandidateSchema)),
  ),
  get("/attendance-reader-links", manage, (ctx) => {
    const candidates = people(ctx.viewer);
    const data = ofTenant(mockDb.iotDevices, ctx.viewer.tenantId).flatMap((device) =>
      (assigned.get(device) ?? []).flatMap(({ id, profileId, startsOn, endsOn }) => {
        const who = candidates.find((p) => p.profileId === profileId);
        return who ? [{ id, deviceId: device.id, name: who.name, startsOn, endsOn }] : [];
      }),
    );
    return list(ctx, data, pageSchema(ReaderLinkSchema));
  }),
  get("/attendance-reader-scans", supervise, (ctx) => list(ctx, [], pageSchema(ReaderScanSchema))),
  onlineWrite("post", "/attendance-reader-links", manage, ({ viewer, input }) => {
    const data = input(ReaderLinkInputSchema);
    const { deviceId, profileId, startsOn, endsOn } = data;
    const person = found(people(viewer).find((p) => p.profileId === profileId));
    const device = ownRow(mockDb.iotDevices, viewer, deviceId);
    if (device.kind !== "access_reader" || device.status !== "active")
      throw new ApiFailure("not_found");
    const links = assigned.get(device) ?? [];
    if (
      mockDb.iotAccessEvents.some((e) => e.deviceId === deviceId) ||
      links.some(
        (l) =>
          (l.profileId === profileId || l.machineCode === data.machineCode) &&
          l.startsOn <= endsOn &&
          l.endsOn >= startsOn,
      )
    )
      throw new ApiFailure("conflict");
    const id = newId("rl");
    return {
      row: { id, deviceId, name: person.name, startsOn, endsOn },
      targetType: "attendanceReader",
      fields: ["deviceId", "profileId", "startsOn", "endsOn"],
      apply: () => assigned.set(device, [{ id, ...data }, ...links]),
    };
  }),
];
