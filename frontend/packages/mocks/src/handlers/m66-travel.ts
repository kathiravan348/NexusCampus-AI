import {
  DrivingRuleInputSchema,
  HiredBusInputSchema,
  HiredDriverContactsSchema,
  TripBusTravelPlanInputSchema,
  TripDriverSheetSchema,
  TripTravelViewSchema,
  type Trip,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { input } from "./m53-writes";
import { canManageGroups, groupsStore } from "./m66-groups-store";
import { journeyStore, scopedJourneyTrip } from "./m66-journey-store";
import {
  buildDriverSheet,
  buildHiredContacts,
  buildTravelView,
  travelStore,
  tripReturnDate,
} from "./m66-travel-store";
import { MANAGE, RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { appendAudit, newId } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

function checkDriverOverlap(
  trip: Trip,
  busId: string,
  drivers: readonly { staffProfileId: string | null; startsAt: string; endsAt: string }[],
): void {
  const ts = travelStore();
  const byStaff = new Map<string, { startsAt: string; endsAt: string }[]>();
  for (const d of drivers) {
    if (!d.staffProfileId) continue;
    byStaff.set(d.staffProfileId, [...(byStaff.get(d.staffProfileId) ?? []), d]);
  }
  for (const [sid, periods] of byStaff) {
    const profile = ofTenant(mockDb.roleProfiles, trip.tenantId).find(
      (rp) => rp.id === sid && rp.kind === "staff",
    );
    if (!profile || profile.status !== "active") throw new ApiFailure("conflict");
    periods.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    for (let i = 1; i < periods.length; i++) {
      if (Date.parse(periods[i]!.startsAt) < Date.parse(periods[i - 1]!.endsAt)) {
        throw new ApiFailure("conflict");
      }
    }
    for (const p of periods) {
      const sDay = p.startsAt.slice(0, 10);
      const eDay = p.endsAt.slice(0, 10);
      if (
        profile.effectiveFrom > sDay ||
        (profile.effectiveTo !== null && profile.effectiveTo < eDay)
      ) {
        throw new ApiFailure("conflict");
      }
      const sMs = Date.parse(p.startsAt);
      const eMs = Date.parse(p.endsAt);
      const clash = ts.drivers.some((other) => {
        if (other.staffProfileId !== sid || other.busId === busId) return false;
        const otherTrip = ofTenant(mockDb.trips, trip.tenantId).find((t) => t.id === other.tripId);
        if (otherTrip?.status === "cancelled") return false;
        return Date.parse(other.startsAt) < eMs && Date.parse(other.endsAt) > sMs;
      });
      if (clash) throw new ApiFailure("conflict");
      const assignedVehicles = new Set(
        ofTenant(mockDb.driverAssignments, trip.tenantId)
          .filter(
            (a) =>
              a.driverStaffProfileId === sid &&
              a.validFrom <= eDay &&
              (a.validTo === null || a.validTo >= sDay),
          )
          .map((a) => a.vehicleId),
      );
      const runClash = ofTenant(mockDb.transportTrips, trip.tenantId).some(
        (run) =>
          assignedVehicles.has(run.vehicleId) &&
          run.status !== "cancelled" &&
          run.date >= sDay &&
          run.date <= eDay,
      );
      if (runClash) throw new ApiFailure("conflict");
    }
  }
}

function saveDrivingRule(ctx: Context): RunResult {
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.id, { manage: true });
  const body = input(DrivingRuleInputSchema, ctx.raw);
  const { institutionId } = tripReturnDate(trip);
  travelStore().rules.set(`${trip.tenantId}:${institutionId}`, {
    tenantId: trip.tenantId,
    institutionId,
    maxDriveMinutes: body.maxDriveMinutes,
    minBreakMinutes: body.minBreakMinutes,
    maxDailyDriveMinutes: body.maxDailyDriveMinutes,
    source: body.source,
    verifiedByStaffProfileId: ctx.staffId!,
    verifiedAt: ctx.now,
  });
  return {
    body: buildTravelView(ctx.viewer, trip, staffId),
    audits: [
      {
        targetType: "institutionDrivingRule",
        targetId: institutionId,
        fields: [
          "maxDriveMinutes",
          "minBreakMinutes",
          "maxDailyDriveMinutes",
          "source",
          "verifiedAt",
        ],
      },
    ],
    apply: () => undefined,
  };
}

function saveBusTravel(ctx: Context): RunResult {
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.id, { record: true });
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("forbidden");
  const body = input(TripBusTravelPlanInputSchema, ctx.raw);
  if (
    body.tripVersion !== trip.currentVersion ||
    ["completed", "cancelled"].includes(trip.status)
  ) {
    throw new ApiFailure("conflict");
  }
  const busId = ctx.params["busId"];
  const bus = groupsStore().buses.find(
    (b) => b.id === busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (!bus) throw new ApiFailure("not_found");
  checkDriverOverlap(trip, bus.id, body.drivers);

  const ts = travelStore();
  if (body.schoolPhone !== undefined && body.schoolPhone !== null) {
    ts.schoolPhones.set(bus.id, body.schoolPhone);
  }
  ts.stops = ts.stops.filter((s) => s.busId !== bus.id);
  ts.drivers = ts.drivers.filter((d) => d.busId !== bus.id);

  const js = journeyStore();
  let nextPos =
    Math.max(
      -1,
      ...js.checkpoints
        .filter(
          (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion && c.position < 100,
        )
        .map((c) => c.position),
    ) + 1;

  body.stops.forEach((s, position) => {
    let checkpointId: string | null = null;
    if (s.createCheckpoint) {
      if (nextPos >= 100) throw new ApiFailure("conflict");
      checkpointId = newId("trip-checkpoint");
      const prefix = s.kind.replace("_", " ").replace(/^./, (c) => c.toUpperCase());
      js.checkpoints.push({
        id: checkpointId,
        tripId: trip.id,
        tripVersion: trip.currentVersion,
        position: nextPos++,
        kind: "stop",
        name: `${prefix}: ${s.place}`.slice(0, 100).trim(),
        place: s.place,
        plannedAt: s.plannedAt,
      });
    }
    ts.stops.push({
      id: newId("trip-bus-stop"),
      tenantId: trip.tenantId,
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      busId: bus.id,
      position,
      kind: s.kind,
      place: s.place,
      plannedAt: s.plannedAt,
      minutes: s.minutes,
      checkpointId,
    });
  });

  body.drivers.forEach((d, position) => {
    ts.drivers.push({
      id: newId("trip-bus-driver"),
      tenantId: trip.tenantId,
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      busId: bus.id,
      position,
      role: d.role,
      staffProfileId: d.staffProfileId,
      startsAt: d.startsAt,
      endsAt: d.endsAt,
    });
  });

  return {
    body: buildTravelView(ctx.viewer, trip, staffId),
    audits: [
      {
        targetType: "tripBusTravel",
        targetId: bus.id,
        fields: ["tripId", "stops", "drivers", "schoolPhone"],
      },
    ],
    apply: () => undefined,
  };
}

function saveHiredBus(ctx: Context): RunResult {
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.id, { record: true });
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("forbidden");
  const body = input(HiredBusInputSchema, ctx.raw);
  if (
    body.tripVersion !== trip.currentVersion ||
    ["completed", "cancelled"].includes(trip.status)
  ) {
    throw new ApiFailure("conflict");
  }
  const busId = ctx.params["busId"];
  const bus = groupsStore().buses.find(
    (b) => b.id === busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (!bus) throw new ApiFailure("not_found");
  if (bus.vehicleId !== null) throw new ApiFailure("conflict");

  const ts = travelStore();
  ts.hiredBusIds.add(bus.id);
  if (body.schoolPhone !== undefined && body.schoolPhone !== null) {
    ts.schoolPhones.set(bus.id, body.schoolPhone);
  }
  ts.hired = ts.hired.filter((h) => h.busId !== bus.id);
  ts.hired.push({
    id: newId("trip-hired-bus"),
    tenantId: trip.tenantId,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    busId: bus.id,
    company: body.company,
    plate: body.plate,
    seats: body.seats,
    driverName: body.driverName,
    driverPhone: body.driverPhone,
    updatedAt: ctx.now,
    updatedByStaffProfileId: ctx.staffId!,
  });
  ts.papers = ts.papers.filter((p) => p.busId !== bus.id);
  for (const p of body.papers) {
    ts.papers.push({
      id: newId("trip-bus-paper"),
      tenantId: trip.tenantId,
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      busId: bus.id,
      kind: p.kind,
      last4: p.last4,
      validUntil: p.validUntil,
      checkedByStaffProfileId: ctx.staffId!,
      checkedAt: ctx.now,
    });
  }
  return {
    body: buildTravelView(ctx.viewer, trip, staffId),
    audits: [
      {
        targetType: "tripHiredBus",
        targetId: bus.id,
        fields: ["tripId", "company", "plate", "seats", "papers", "driverName", "driverPhone"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66TravelHandlers = [
  get("/trips/:id/travel", READ, (ctx) => {
    const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(TripTravelViewSchema, buildTravelView(ctx.viewer, trip, staffId));
  }),
  get("/trips/:id/travel/hired-contacts", READ, async (ctx) => {
    const { trip } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    await appendAudit(ctx.viewer, {
      module: "M66",
      action: "m66.hiredDriverContact.read",
      targetType: "trip",
      targetId: trip.id,
      fields: ["driverName", "driverPhone"],
    });
    const res = ok(HiredDriverContactsSchema, buildHiredContacts(trip));
    res.headers.set("Cache-Control", "no-store");
    return res;
  }),
  get("/trips/:id/buses/:busId/driver-sheet", READ, (ctx) => {
    const { trip } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(TripDriverSheetSchema, buildDriverSheet(trip, ctx.params["busId"] ?? ""));
  }),
  writeM66("post", "/trips/:id/driving-rule", MANAGE, saveDrivingRule),
  writeM66("post", "/trips/:id/buses/:busId/travel", RECORD, saveBusTravel),
  writeM66("post", "/trips/:id/buses/:busId/hired", RECORD, saveHiredBus),
];
