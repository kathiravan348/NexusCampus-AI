import {
  BusPickupSchema,
  BusPickupInputSchema,
  PickupDeskSchema,
  type PickupDesk,
  type BusPickup,
  pageSchema,
  type TransportTrip,
} from "@nexus/contracts";
import { ApiFailure, entitled, tenantDate, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { mine } from "./m52-duties";
import { tenantRow, input } from "./m52-trip-writes";
import { get, list, ok } from "./route";
import { writeRoute, appendAudit, newId } from "./write";

const rights = {
  family: "m52.transport.read",
  school: "m52.transport.manage",
  bus: "m52.attendance.take",
  gate: "m60.pickup.verify",
};
const actions = new WeakMap<
  TransportTrip,
  Map<string, { personId: string; approved: boolean; bus: boolean; gate: boolean }>
>();
function rows(viewer: Viewer, desk: PickupDesk) {
  const { tenantId, personId } = viewer;
  const today = tenantDate(tenantId);
  const result: BusPickup[] = [];
  if (!viewer.permissions.has(rights[desk])) throw new ApiFailure("forbidden");
  if (!entitled(tenantId, "M60")) return result;
  if (
    desk !== "family" &&
    !ofTenant(mockDb.roleProfiles, tenantId).some(
      (p) =>
        p.personId === personId &&
        p.kind === "staff" &&
        p.status === "active" &&
        p.effectiveFrom <= today &&
        (!p.effectiveTo || p.effectiveTo >= today),
    )
  )
    throw new ApiFailure("forbidden");
  for (const trip of ofTenant(mockDb.transportTrips, tenantId)) {
    if (trip.date !== today || !(trip.status === "scheduled" || trip.status === "running"))
      continue;
    const route = tenantRow(mockDb.transportRoutes, tenantId, trip.routeId);
    if (route.direction !== "from_campus" || (desk === "bus" && !mine(viewer, trip))) continue;
    const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
    if (desk !== "family" && !allowedAt(viewer, rights[desk], campus.institutionId, campus.id))
      continue;
    const zone = tenantRow(mockDb.institutions, tenantId, campus.institutionId).locale.timeZone;
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date());
    const first = [...route.stops].sort((x, y) => x.order - y.order)[0];
    for (const stop of ofTenant(mockDb.stopAssignments, tenantId)) {
      if (
        stop.routeId !== route.id ||
        stop.validFrom > today ||
        (stop.validTo && stop.validTo < today)
      )
        continue;
      const learner = tenantRow(mockDb.learners, tenantId, stop.learnerId);
      const state = actions.get(trip)?.get(learner.id);
      if (
        !state &&
        (desk !== "family" || trip.status !== "scheduled" || !first || clock >= first.scheduledTime)
      )
        continue;
      if (desk === "family" && state && state.personId !== personId) continue;
      if ((desk === "bus" || desk === "gate") && !state?.approved) continue;
      if (
        learner.institutionId !== campus.institutionId ||
        !ofTenant(mockDb.guardianRelationships, tenantId).some(
          (g) =>
            g.guardianPersonId === (state?.personId ?? personId) &&
            g.learnerPersonId === learner.personId &&
            g.parentalResponsibility &&
            g.pickupRight === "allowed" &&
            g.effectiveFrom <= today &&
            (!g.effectiveTo || g.effectiveTo >= today),
        )
      )
        continue;
      if (
        ofTenant(mockDb.gateRestrictions, tenantId).some(
          (g) =>
            g.learnerId === learner.id &&
            g.activeFrom <= today &&
            (!g.activeTo || g.activeTo >= today),
        )
      )
        continue;
      const p = tenantRow(mockDb.people, tenantId, learner.personId);
      const boarded = ofTenant(mockDb.boardingScans, tenantId).some(
        (x) => x.learnerId === learner.id && x.tripId === trip.id && x.event === "boarded",
      );
      result.push({
        tripId: trip.id,
        learnerId: learner.id,
        route: route.name,
        name: p.preferredName || p.legalName,
        requested: !!state,
        approved: !!state?.approved,
        bus: !!state?.bus,
        gate: !!state?.gate,
        boarded,
      });
    }
  }
  return result;
}
export const pickupHandlers = [
  get("/bus-pickups/:desk", { module: "M52" }, (ctx) =>
    list(
      ctx,
      rows(ctx.viewer, input(PickupDeskSchema, ctx.params["desk"])),
      pageSchema(BusPickupSchema),
    ),
  ),
  writeRoute("post", "/bus-pickups/:desk", { module: "M52", permission: null }, async (ctx) => {
    const desk = input(PickupDeskSchema, ctx.params["desk"]);
    const { tenantId, personId } = ctx.viewer;
    const choice = input(BusPickupInputSchema, await ctx.request.json());
    const row = rows(ctx.viewer, desk).find(
      (x) => x.tripId === choice.tripId && x.learnerId === choice.learnerId,
    );
    if (!row) throw new ApiFailure("not_found");
    const trip = tenantRow(mockDb.transportTrips, tenantId, row.tripId);
    const field = desk === "family" ? "requested" : desk === "school" ? "approved" : desk;
    if (row[field]) throw new ApiFailure("conflict");
    let map = actions.get(trip);
    if (!map) {
      map = new Map();
      actions.set(trip, map);
    }
    const state = map.get(row.learnerId) ?? { personId, approved: false, bus: false, gate: false };
    if (desk === "school" && state.personId === personId) throw new ApiFailure("forbidden");
    if (field !== "requested") state[field] = true;
    map.set(row.learnerId, state);
    await appendAudit(ctx.viewer, {
      module: "M52",
      action: "m52.pickup." + desk,
      targetType: "busPickup",
      targetId: newId("pickup"),
      fields: [field],
    });
    return ok(BusPickupSchema, { ...row, [field]: true });
  }),
];
