import {
  StudentBusListSchema,
  StudentLeaderConfirmInputSchema,
  StudentLeaderMarkInputSchema,
  StudentLeaderSetupInputSchema,
  StudentMarkReceiptSchema,
  type Trip,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { activeProfile, input, tenantRow } from "./m53-writes";
import {
  activeStaffId,
  busStaffIds,
  canManageGroups,
  groupsStore,
  latestPlacements,
  LEAD,
  type StoredStudentMark,
} from "./m66-groups-store";
import { buildGroupsView } from "./m66-groups-view";
import { journeyParticipants, journeyStore, scopedJourneyTrip } from "./m66-journey-store";
import { notifyCount } from "./m66-messages-store";
import { RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

function qualifiedStudent(
  viewer: Viewer,
  trip: Trip,
  busId: string,
  learnerId: string,
  minAge: number,
  own: boolean,
) {
  const version = ofTenant(mockDb.tripVersions, trip.tenantId).find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  );
  if (!version || !trip.learnerIds.includes(learnerId)) return false;
  const day = tenantDate(trip.tenantId, new Date(version.departsAt));
  const learner = ofTenant(mockDb.learners, trip.tenantId).find(
    (l) => l.id === learnerId && l.status === "enrolled",
  );
  if (!learner) return false;
  const person = ofTenant(mockDb.people, trip.tenantId).find(
    (p) => p.id === learner.personId && p.retentionState === "active",
  );
  if (!person || (own && person.id !== viewer.personId) || !person.dateOfBirth) return false;
  const rp = ofTenant(mockDb.roleProfiles, trip.tenantId).find(
    (r) =>
      r.id === learner.roleProfileId &&
      r.kind === "learner" &&
      activeProfile(trip.tenantId, day, r),
  );
  if (!rp) return false;
  const [by, bm, bd] = person.dateOfBirth.split("-").map(Number);
  const [dy, dm, dd] = day.split("-").map(Number);
  if (dy! - by! - (dm! < bm! || (dm === bm && dd! < bd!) ? 1 : 0) < minAge) return false;
  const latest = latestPlacements(
    groupsStore().placements.filter(
      (p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion,
    ),
  );
  return latest.get(`learner:${learnerId}`)?.busId === busId;
}

function leaderBus(viewer: Viewer, tripId: string | undefined, busId: string | undefined) {
  const trip = tenantRow(mockDb.trips, viewer.tenantId, tripId);
  if (!["confirmed", "running"].includes(trip.status)) throw new ApiFailure("not_found");
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  if (!allowedAt(viewer, LEAD, campus.institutionId, campus.id)) throw new ApiFailure("not_found");
  const bus = groupsStore().buses.find(
    (b) => b.id === busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (
    !bus ||
    !bus.studentLeaderActive ||
    !bus.studentLeaderLearnerId ||
    !bus.studentLeaderMinAge ||
    !qualifiedStudent(
      viewer,
      trip,
      bus.id,
      bus.studentLeaderLearnerId,
      bus.studentLeaderMinAge,
      true,
    )
  ) {
    throw new ApiFailure("not_found");
  }
  return { trip, bus };
}

function confirmStudentMark(ctx: Context): RunResult {
  const body = input(StudentLeaderConfirmInputSchema, ctx.raw);
  const gs = groupsStore();
  const mark = gs.studentMarks.find((m) => m.id === ctx.id && m.tenantId === ctx.tenantId);
  if (!mark) throw new ApiFailure("not_found");
  const { trip } = scopedJourneyTrip(ctx.viewer, mark.tripId, { record: true });
  if (mark.tripVersion !== trip.currentVersion || !["confirmed", "running"].includes(trip.status)) {
    throw new ApiFailure("conflict");
  }
  if (!busStaffIds(trip, mark.busId).has(ctx.staffId!)) throw new ApiFailure("forbidden");
  const leaderLearner = ofTenant(mockDb.learners, ctx.tenantId).find(
    (l) => l.id === mark.leaderLearnerId,
  );
  if (leaderLearner?.personId === ctx.viewer.personId) throw new ApiFailure("forbidden");
  if (gs.confirmedMarkIds.has(mark.id)) throw new ApiFailure("conflict");
  const latest = latestPlacements(
    gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
  );
  const pl = latest.get(`learner:${mark.riderLearnerId}`);
  if (!pl || pl.busId !== mark.busId) throw new ApiFailure("conflict");
  const officialId = newId("trip-journey-mark");
  journeyStore().marks.push({
    id: officialId,
    tenantId: ctx.tenantId,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    checkpointId: mark.checkpointId,
    personKind: "learner",
    personRefId: mark.riderLearnerId,
    status: "present",
    recordedAt: mark.recordedAt,
    recordedByStaffProfileId: ctx.staffId!,
    clientId: globalThis.crypto.randomUUID(),
    deviceId: body.deviceId,
    busId: mark.busId,
    groupId: pl.groupId,
  });
  gs.confirmedMarkIds.add(mark.id);
  notifyCount(trip, mark.checkpointId);
  return {
    body: StudentMarkReceiptSchema.parse({ id: officialId }),
    audits: [
      {
        targetType: "tripJourneyMark",
        targetId: officialId,
        fields: ["tripId", "checkpointId", "busId", "studentLeaderMarkId"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66StudentLeaderHandlers = [
  get("/trips/:id/buses/:busId/student-leader-list", { module: "M66", permission: LEAD }, (ctx) => {
    const { trip, bus } = leaderBus(ctx.viewer, ctx.params["id"], ctx.params["busId"]);
    const gs = groupsStore();
    const latest = latestPlacements(
      gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
    );
    const learnerNames = new Map(
      journeyParticipants(trip)
        .filter((p) => p.kind === "learner")
        .map((p) => [p.refId, p.name]),
    );
    const busLearners = [...latest.values()]
      .filter((p) => p.personKind === "learner" && p.busId === bus.id)
      .map((p) => p.personRefId);
    const proposed = gs.studentMarks.filter(
      (m) => m.busId === bus.id && m.tripVersion === trip.currentVersion,
    );
    const cps = journeyStore()
      .checkpoints.filter(
        (c) =>
          c.tripId === trip.id &&
          c.tripVersion === trip.currentVersion &&
          !c.kind.endsWith("_check"),
      )
      .sort((a, b) => a.position - b.position);
    return ok(StudentBusListSchema, {
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      busId: bus.id,
      busLabel: bus.label,
      checkpoints: cps.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      riders: busLearners.map((lid) => ({
        learnerId: lid,
        name: learnerNames.get(lid) ?? lid,
        events: [
          ...new Set(proposed.filter((m) => m.riderLearnerId === lid).map((m) => m.event)),
        ].sort(),
      })),
    });
  }),
  writeRoute(
    "post",
    "/trips/:id/buses/:busId/student-leader",
    { module: "M66", permission: null },
    async ({ viewer, request, params }) => {
      if (!viewer.permissions.has("m66.trips.manage") && !viewer.permissions.has(RECORD)) {
        throw new ApiFailure("forbidden");
      }
      if (!activeStaffId(viewer)) throw new ApiFailure("forbidden");
      const trip = tenantRow(mockDb.trips, viewer.tenantId, params["id"]);
      if (!canManageGroups(viewer, trip)) throw new ApiFailure("not_found");
      const body = input(
        StudentLeaderSetupInputSchema,
        await request.json().catch(() => undefined),
      );
      if (
        body.tripVersion !== trip.currentVersion ||
        ["completed", "cancelled"].includes(trip.status)
      ) {
        throw new ApiFailure("conflict");
      }
      const bus = groupsStore().buses.find(
        (b) =>
          b.id === params["busId"] && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
      );
      if (!bus) throw new ApiFailure("not_found");
      if (
        body.active &&
        (busStaffIds(trip, bus.id).size === 0 ||
          !qualifiedStudent(viewer, trip, bus.id, body.learnerId!, body.minimumAge!, false))
      ) {
        throw new ApiFailure("conflict");
      }
      bus.studentLeaderLearnerId = body.learnerId;
      bus.studentLeaderMinAge = body.minimumAge;
      bus.studentLeaderActive = body.active;
      await appendAudit(viewer, {
        module: "M66",
        action: viewer.permissions.has("m66.trips.manage") ? "m66.trips.manage" : RECORD,
        targetType: "tripBusStudentLeader",
        targetId: bus.id,
        fields: ["studentLeaderActive", "studentLeaderMinAge"],
      });
      return json(buildGroupsView(viewer, trip), 200);
    },
  ),
  writeRoute(
    "post",
    "/trip-student-leader-marks",
    { module: "M66", permission: LEAD },
    async ({ viewer, request }) => {
      const body = input(StudentLeaderMarkInputSchema, await request.json().catch(() => undefined));
      const { trip, bus } = leaderBus(viewer, body.tripId, body.busId);
      const gs = groupsStore();
      const existing = gs.studentMarks.find(
        (m) => m.tenantId === viewer.tenantId && m.clientId === body.clientId,
      );
      if (existing) {
        if (
          existing.tripId !== trip.id ||
          existing.tripVersion !== body.tripVersion ||
          existing.busId !== bus.id ||
          existing.checkpointId !== body.checkpointId ||
          existing.leaderLearnerId !== bus.studentLeaderLearnerId ||
          existing.riderLearnerId !== body.riderLearnerId ||
          existing.event !== body.event ||
          existing.recordedAt !== body.recordedAt
        ) {
          throw new ApiFailure("conflict");
        }
        return json({ id: existing.id }, 200);
      }
      if (body.tripVersion !== trip.currentVersion || Date.parse(body.recordedAt) > Date.now()) {
        throw new ApiFailure("conflict");
      }
      const cp = journeyStore().checkpoints.find(
        // Night and morning checks belong to staff on duty; a bus list never reaches them.
        (c) => c.id === body.checkpointId && c.tripId === trip.id && !c.kind.endsWith("_check"),
      );
      if (!cp) throw new ApiFailure("not_found");
      if (cp.tripVersion !== trip.currentVersion) throw new ApiFailure("conflict");
      // A confirmed mark counts as present, so "got off" is refused where people on the bus are counted.
      if (body.event === "got_off" && (cp.kind === "departure" || cp.kind === "bus")) {
        throw new ApiFailure("conflict");
      }
      const latest = latestPlacements(
        gs.placements.filter((p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion),
      );
      if (latest.get(`learner:${body.riderLearnerId}`)?.busId !== bus.id) {
        throw new ApiFailure("not_found");
      }
      const row: StoredStudentMark = {
        id: newId("trip-sl-mark"),
        tenantId: viewer.tenantId,
        leaderLearnerId: bus.studentLeaderLearnerId!,
        ...body,
      };
      gs.studentMarks.push(row);
      await appendAudit(viewer, {
        module: "M66",
        action: LEAD,
        targetType: "tripStudentLeaderMark",
        targetId: row.id,
        fields: ["busId", "checkpointId", "event"],
      });
      return json({ id: row.id }, 201);
    },
  ),
  writeM66("post", "/trip-student-leader-marks/:id/confirm", RECORD, confirmStudentMark),
];
