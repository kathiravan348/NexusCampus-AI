import {
  LeaderChoices,
  LeaderConfirmation,
  LeaderList,
  LeaderPending,
  LeaderProposal,
  LeaderSetupSchema,
  pageSchema,
  type TransportTrip,
  type LeaderProposalInput,
} from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { leaders } from "./m52-daily";
import { mine } from "./m52-duties";
import { dutyStaff, input, MANAGE, recordScan, tenantRow, writeM52 } from "./m52-trip-writes";
import { found, get, list, ok } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";
const LEAD = "m52.leader.mark";
const TAKE = "m52.attendance.take";
type Proposal = LeaderProposalInput & { id: string; leaderId: string; stopId: string };
const marks = new WeakMap<TransportTrip, Proposal[]>();
function riders(trip: TransportTrip) {
  const route = tenantRow(mockDb.transportRoutes, trip.tenantId, trip.routeId);
  return mockDb.stopAssignments
    .filter(
      (a) =>
        a.tenantId === trip.tenantId &&
        a.routeId === trip.routeId &&
        a.validFrom <= trip.date &&
        (!a.validTo || a.validTo >= trip.date),
    )
    .map((a) => {
      const learner = tenantRow(mockDb.learners, trip.tenantId, a.learnerId);
      const p = tenantRow(mockDb.people, trip.tenantId, learner.personId);
      return {
        id: a.learnerId,
        name: p.preferredName ?? p.legalName,
        stopId: a.stopId,
        stop: found(route.stops.find((s) => s.id === a.stopId)).name,
      };
    });
}
function config(viewer: Viewer, id: string | undefined) {
  const trip = tenantRow(mockDb.transportTrips, viewer.tenantId, id);
  const route = tenantRow(mockDb.transportRoutes, viewer.tenantId, trip.routeId);
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, route.campusId);
  if (!allowedAt(viewer, MANAGE, campus.institutionId, campus.id))
    throw new ApiFailure("not_found");
  return {
    trip,
    row: {
      id: trip.id,
      leaderId: null,
      minimumAge: null,
      ...leaders.get(trip),
      candidates: riders(trip).map(({ id, name }) => ({ id, name })),
    },
  };
}
function eligible(trip: TransportTrip, id: string, age: number, viewer?: Viewer) {
  const l = tenantRow(mockDb.learners, trip.tenantId, id);
  const p = tenantRow(mockDb.people, trip.tenantId, l.personId);
  const profile = tenantRow(mockDb.roleProfiles, trip.tenantId, l.roleProfileId);
  const born = p.dateOfBirth;
  return (
    !!born &&
    l.status === "enrolled" &&
    profile.status === "active" &&
    profile.effectiveFrom <= trip.date &&
    (!profile.effectiveTo || profile.effectiveTo >= trip.date) &&
    (!viewer || viewer.personId === p.id) &&
    riders(trip).some((x) => x.id === id) &&
    Number(trip.date.slice(0, 4)) -
      Number(born.slice(0, 4)) -
      Number(trip.date.slice(5) < born.slice(5)) >=
      age
  );
}
function own(viewer: Viewer, trip: TransportTrip, at: string) {
  const setup = leaders.get(trip);
  if (
    !setup?.leaderId ||
    !setup.minimumAge ||
    !dutyStaff.get(trip)?.takerId ||
    trip.status !== "running" ||
    !trip.startedAt ||
    Date.parse(at) < Date.parse(trip.startedAt) ||
    Date.parse(at) > Date.now() ||
    tenantDate(viewer.tenantId, at) !== trip.date ||
    !eligible(trip, setup.leaderId, setup.minimumAge, viewer)
  )
    return;
  return setup.leaderId;
}
function pending(viewer: Viewer, trip: TransportTrip) {
  if (!mine(viewer, trip) || trip.status !== "running" || tenantDate(viewer.tenantId) !== trip.date)
    throw new ApiFailure("not_found");
  return (marks.get(trip) ?? []).filter(
    (m) =>
      riders(trip).some((x) => x.id === m.riderId) &&
      !mockDb.boardingScans.some(
        (s) =>
          s.tenantId === trip.tenantId &&
          s.tripId === trip.id &&
          s.learnerId === m.riderId &&
          (s.event === m.event || s.event === "absent"),
      ),
  );
}

export const leaderHandlers = [
  get("/transport-trips/:id/leader", { module: "M52", permission: MANAGE }, (ctx) =>
    ok(LeaderChoices, config(ctx.viewer, ctx.params["id"]).row),
  ),
  writeM52("post", "/transport-trips/:id/leader", MANAGE, (ctx) => {
    const { trip, row } = config(ctx.viewer, ctx.id);
    const change = input(LeaderSetupSchema, ctx.raw);
    if (
      !["scheduled", "running"].includes(trip.status) ||
      (change.leaderId &&
        (!dutyStaff.get(trip)?.takerId ||
          !change.minimumAge ||
          !eligible(trip, change.leaderId, change.minimumAge)))
    )
      throw new ApiFailure("conflict");
    return {
      row: { ...row, ...change },
      status: 200,
      targetType: "transportTrip",
      fields: ["leaderId", "minimumAge"],
      apply: () => leaders.set(trip, change),
    };
  }),
  get("/bus-leader-lists", { module: "M52", permission: LEAD }, (ctx) => {
    const rows = mockDb.transportTrips
      .filter(
        (t) => t.tenantId === ctx.viewer.tenantId && own(ctx.viewer, t, new Date().toISOString()),
      )
      .map((t) => ({
        id: t.id,
        date: t.date,
        riders: riders(t).map(({ id, name, stop }) => ({
          id,
          name,
          stop,
          events: [
            ...new Set([
              ...(marks.get(t) ?? []).filter((m) => m.riderId === id).map((m) => m.event),
              ...mockDb.boardingScans
                .filter((x) => x.tenantId === t.tenantId && x.tripId === t.id && x.learnerId === id)
                .map((x) => x.event)
                .filter((x) => x !== "absent"),
            ]),
          ],
        })),
      }));
    return list(ctx, rows, pageSchema(LeaderList));
  }),
  writeRoute("post", "/bus-leader-marks", { module: "M52", permission: LEAD }, async (ctx) => {
    const data = await readBody(ctx.request, LeaderProposal);
    const trip = tenantRow(mockDb.transportTrips, ctx.viewer.tenantId, data.tripId);
    const leaderId = found(own(ctx.viewer, trip, data.at));
    const rider = found(riders(trip).find((r) => r.id === data.riderId));
    const entries = marks.get(trip) ?? [];
    const old = entries.find((m) => m.clientId === data.clientId);
    if (
      old &&
      old.leaderId === leaderId &&
      old.event === data.event &&
      old.riderId === data.riderId
    )
      return json({ id: old.id });
    if (
      old ||
      entries.some((m) => m.event === data.event && m.riderId === data.riderId) ||
      mockDb.boardingScans.some(
        (x) =>
          x.tripId === trip.id &&
          x.tenantId === trip.tenantId &&
          x.learnerId === rider.id &&
          (x.event === data.event || x.event === "absent"),
      )
    )
      throw new ApiFailure("conflict");
    const id = crypto.randomUUID();
    marks.set(trip, [...entries, { ...data, id, stopId: rider.stopId, leaderId }]);
    await appendAudit(ctx.viewer, {
      module: "M52",
      action: LEAD,
      targetType: "busLeaderMark",
      targetId: id,
      fields: ["event", "at"],
    });
    return json({ id });
  }),
  get("/transport-trips/:id/leader-review", { module: "M52", permission: TAKE }, (ctx) => {
    const trip = tenantRow(mockDb.transportTrips, ctx.viewer.tenantId, ctx.params["id"]);
    const rows = pending(ctx.viewer, trip).map((m) => ({
      id: m.id,
      name: found(riders(trip).find((r) => r.id === m.riderId)).name,
      event: m.event,
    }));
    return list(ctx, rows, pageSchema(LeaderPending));
  }),
  writeM52("post", "/bus-leader-marks/:id/confirm", TAKE, (ctx) => {
    const trip = found(
      mockDb.transportTrips.find(
        (t) => t.tenantId === ctx.tenantId && marks.get(t)?.some((m) => m.id === ctx.id),
      ),
    );
    const m = found(pending(ctx.viewer, trip).find((m) => m.id === ctx.id));
    if (tenantRow(mockDb.learners, ctx.tenantId, m.leaderId).personId === ctx.viewer.personId)
      throw new ApiFailure("not_found");
    const { deviceId } = input(LeaderConfirmation, ctx.raw);
    const result = recordScan({
      ...ctx,
      raw: {
        tripId: trip.id,
        learnerId: m.riderId,
        stopId: m.stopId,
        event: m.event,
        at: m.at,
        method: "manual",
        clientId: m.id,
        deviceId,
      },
    });
    if (result instanceof Response) throw new ApiFailure("conflict");
    return { ...result, row: { id: result.row.id }, status: 200 };
  }),
];
