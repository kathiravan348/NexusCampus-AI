import {
  JourneyClearanceInputSchema,
  JourneyExceptionsSchema,
  JourneyMarkInputSchema,
  JourneyPlanInputSchema,
  JourneyViewSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { groupsStore, latestPlacements } from "./m66-groups-store";
import { ensureMockMissingCase, expectedAtCheckpoint, movementsStore } from "./m66-movements-store";
import { notifyCount } from "./m66-messages-store";
import { requireNightCheckActor } from "./m66-stays-store";
import { relinkMockStops } from "./m66-travel-checkpoints";
import { mockBusesReadyForDeparture } from "./m66-travel-store";
import { input } from "./m53-writes";
import {
  buildJourneyView,
  journeyParticipants,
  journeyStore,
  latestMarksMap,
  scopedJourneyTrip,
  staffName,
  type StoredCheckpoint,
  type StoredClearance,
  type StoredHelper,
  type StoredMark,
} from "./m66-journey-store";
import { MANAGE, RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { appendAudit, json, newId } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

function savePlan(ctx: Context): RunResult {
  const { trip } = scopedJourneyTrip(ctx.viewer, ctx.id, { manage: true });
  const body = input(JourneyPlanInputSchema, ctx.raw);
  const s = journeyStore();
  if (
    body.tripVersion !== trip.currentVersion ||
    ["running", "completed", "cancelled"].includes(trip.status) ||
    s.marks.some((m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion) ||
    s.clearances.some((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion) ||
    // A student leader's waiting mark names a checkpoint of this plan too.
    groupsStore().studentMarks.some(
      (m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion,
    ) ||
    movementsStore().movements.some(
      (m) => m.tripId === trip.id && m.tripVersion === trip.currentVersion,
    ) ||
    movementsStore().cases.some(
      (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion,
    )
  ) {
    throw new ApiFailure("conflict");
  }
  const newCps: StoredCheckpoint[] = body.checkpoints.map((cp, position) => ({
    id: newId("trip-checkpoint"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    position,
    kind: cp.kind,
    name: cp.name,
    place: cp.place,
    plannedAt: cp.plannedAt,
  }));
  const newHelpers: StoredHelper[] = body.helpers.map((h, position) => ({
    id: newId("trip-helper"),
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    position,
    name: h.name,
    roleLabel: h.roleLabel,
  }));
  const oldCps = s.checkpoints;
  s.checkpoints = s.checkpoints.filter(
    (c) =>
      !(
        c.tripId === trip.id &&
        c.tripVersion === trip.currentVersion &&
        c.kind !== "night_check" &&
        c.kind !== "morning_check"
      ),
  );
  s.helpers = s.helpers.filter(
    (h) => !(h.tripId === trip.id && h.tripVersion === trip.currentVersion),
  );
  s.checkpoints.push(...newCps);
  relinkMockStops(trip, oldCps);
  s.helpers.push(...newHelpers);
  return {
    body: buildJourneyView(ctx.viewer, trip),
    audits: [
      {
        targetType: "tripJourneyPlan",
        targetId: trip.id,
        fields: ["tripVersion", "checkpoints", "helpers"],
      },
    ],
    apply: () => undefined,
  };
}

function recordMark(ctx: Context): RunResult | Response {
  const body = input(JourneyMarkInputSchema, ctx.raw);
  const { trip } = scopedJourneyTrip(ctx.viewer, body.tripId, { record: true });
  const s = journeyStore();
  const existing = s.marks.find((m) => m.tenantId === ctx.tenantId && m.clientId === body.clientId);
  if (existing) {
    scopedJourneyTrip(ctx.viewer, existing.tripId, { record: true });
    if (
      existing.tripId !== trip.id ||
      existing.tripVersion !== body.tripVersion ||
      existing.checkpointId !== body.checkpointId ||
      existing.personKind !== body.personKind ||
      existing.personRefId !== body.personRefId ||
      existing.status !== body.status ||
      existing.recordedAt !== body.recordedAt ||
      existing.recordedByStaffProfileId !== ctx.staffId ||
      existing.deviceId !== body.deviceId ||
      (existing.busId ?? null) !== (body.busId ?? null) ||
      (existing.groupId ?? null) !== (body.groupId ?? null)
    ) {
      throw new ApiFailure("conflict");
    }
    return json(buildJourneyView(ctx.viewer, trip), 200);
  }
  if (
    Date.parse(body.recordedAt) > Date.parse(ctx.now) ||
    !["confirmed", "running"].includes(trip.status) ||
    body.tripVersion !== trip.currentVersion
  ) {
    throw new ApiFailure("conflict");
  }
  const cp = s.checkpoints.find((c) => c.id === body.checkpointId && c.tripId === trip.id);
  if (!cp) throw new ApiFailure("not_found");
  if (cp.tripVersion !== trip.currentVersion) throw new ApiFailure("conflict");
  requireNightCheckActor(ctx.viewer, trip, cp, ctx.staffId!);
  if (cp.kind === "departure" && !mockBusesReadyForDeparture(trip)) {
    throw new ApiFailure("conflict");
  }
  const allCps = s.checkpoints
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const expected = expectedAtCheckpoint(
    trip,
    journeyParticipants(trip),
    allCps,
    cp,
    new Map(),
    undefined,
    body.recordedAt,
  );
  const roster = new Set(expected.map((p) => `${p.kind}:${p.refId}`));
  if (!roster.has(`${body.personKind}:${body.personRefId}`)) throw new ApiFailure("conflict");
  if (body.busId || body.groupId) {
    const gs = groupsStore();
    if (
      body.busId &&
      !gs.buses.some(
        (b) => b.id === body.busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
      )
    )
      throw new ApiFailure("conflict");
    if (
      body.groupId &&
      !gs.groups.some(
        (g) =>
          g.id === body.groupId &&
          g.tripId === trip.id &&
          g.tripVersion === trip.currentVersion &&
          (!body.busId || g.busId === body.busId),
      )
    )
      throw new ApiFailure("conflict");
    // An offline count may arrive after a move: it is right when it fits the placement of its own time or today's.
    const rows = gs.placements.filter(
      (p) => p.tripId === trip.id && p.tripVersion === trip.currentVersion,
    );
    const key = `${body.personKind}:${body.personRefId}`;
    const fits = [
      latestPlacements(rows, body.recordedAt).get(key),
      latestPlacements(rows).get(key),
    ];
    if (
      !fits.some(
        (pl) =>
          pl &&
          (!body.busId || pl.busId === body.busId) &&
          (!body.groupId || pl.groupId === body.groupId),
      )
    )
      throw new ApiFailure("conflict");
  }
  const row: StoredMark = {
    id: newId("trip-journey-mark"),
    tenantId: ctx.tenantId,
    recordedByStaffProfileId: ctx.staffId!,
    ...body,
  };
  s.marks.push(row);
  if (body.status === "missing") {
    ensureMockMissingCase(trip, ctx.staffId!, body);
  }
  notifyCount(trip, row.checkpointId);
  return {
    body: buildJourneyView(ctx.viewer, trip),
    status: 201,
    audits: [
      {
        targetType: "tripJourneyMark",
        targetId: row.id,
        fields: ["tripId", "tripVersion", "checkpointId", "personKind", "status", "recordedAt"],
      },
    ],
    apply: () => undefined,
  };
}

function recordClearance(ctx: Context): RunResult | Response {
  const body = input(JourneyClearanceInputSchema, ctx.raw);
  const { trip } = scopedJourneyTrip(ctx.viewer, body.tripId, { record: true });
  const s = journeyStore();
  const existing = s.clearances.find(
    (c) => c.tenantId === ctx.tenantId && c.clientId === body.clientId,
  );
  if (existing) {
    scopedJourneyTrip(ctx.viewer, existing.tripId, { record: true });
    const oldSet = [...new Set(existing.exceptedPeople.map((p) => `${p.kind}:${p.refId}`))]
      .sort()
      .join(",");
    const newSet = [...new Set(body.exceptedPeople.map((p) => `${p.kind}:${p.refId}`))]
      .sort()
      .join(",");
    if (
      existing.tripId !== trip.id ||
      existing.tripVersion !== body.tripVersion ||
      existing.checkpointId !== body.checkpointId ||
      existing.clearedByStaffProfileId !== ctx.staffId ||
      existing.clearedAt !== body.clearedAt ||
      existing.deviceId !== body.deviceId ||
      oldSet !== newSet ||
      existing.reason !== body.reason
    ) {
      throw new ApiFailure("conflict");
    }
    return json(buildJourneyView(ctx.viewer, trip), 200);
  }
  if (
    Date.parse(body.clearedAt) > Date.parse(ctx.now) ||
    !["confirmed", "running"].includes(trip.status) ||
    body.tripVersion !== trip.currentVersion
  ) {
    throw new ApiFailure("conflict");
  }
  const cp = s.checkpoints.find((c) => c.id === body.checkpointId && c.tripId === trip.id);
  if (!cp) throw new ApiFailure("not_found");
  if (cp.tripVersion !== trip.currentVersion) throw new ApiFailure("conflict");
  requireNightCheckActor(ctx.viewer, trip, cp, ctx.staffId!);
  if (cp.kind === "departure" && !mockBusesReadyForDeparture(trip)) {
    throw new ApiFailure("conflict");
  }
  if (body.exceptedPeople.length > 0 && ctx.staffId !== trip.leaderStaffProfileId) {
    throw new ApiFailure("forbidden");
  }
  const allCps = s.checkpoints
    .filter((c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const marksMap = latestMarksMap(s.marks.filter((m) => m.checkpointId === cp.id));
  const roster = expectedAtCheckpoint(
    trip,
    journeyParticipants(trip),
    allCps,
    cp,
    marksMap,
    undefined,
    body.clearedAt,
  );
  const expected = new Set(roster.map((p) => `${p.kind}:${p.refId}`));
  const excepted = new Set(body.exceptedPeople.map((p) => `${p.kind}:${p.refId}`));
  if ([...excepted].some((k) => !expected.has(k))) throw new ApiFailure("conflict");
  const unconfirmed = roster
    .map((p) => `${p.kind}:${p.refId}`)
    .filter((k) => marksMap.get(`${cp.id}:${k}`)?.status !== "present");
  if (unconfirmed.some((k) => !excepted.has(k))) throw new ApiFailure("conflict");
  const row: StoredClearance = {
    id: newId("trip-journey-clearance"),
    tenantId: ctx.tenantId,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    checkpointId: cp.id,
    clearedByStaffProfileId: ctx.staffId!,
    clearedAt: body.clearedAt,
    exceptedPeople: body.exceptedPeople,
    reason: body.reason,
    clientId: body.clientId,
    deviceId: body.deviceId,
  };
  s.clearances.push(row);
  notifyCount(trip, row.checkpointId);
  return {
    body: buildJourneyView(ctx.viewer, trip),
    status: 201,
    audits: [
      {
        targetType: "tripJourneyClearance",
        targetId: row.id,
        fields: ["tripId", "tripVersion", "checkpointId", "clearedAt", "exceptedPeople", "reason"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66JourneyHandlers = [
  get("/trips/:id/journey", READ, (ctx) => {
    const { trip } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(JourneyViewSchema, buildJourneyView(ctx.viewer, trip));
  }),
  get("/trips/:id/journey/exceptions", READ, async (ctx) => {
    const { trip } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    const s = journeyStore();
    const items = s.clearances
      .filter(
        (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion && c.reason !== null,
      )
      .sort((a, b) => Date.parse(a.clearedAt) - Date.parse(b.clearedAt) || a.id.localeCompare(b.id))
      .map((c) => ({
        clearanceId: c.id,
        checkpointId: c.checkpointId,
        clearedAt: c.clearedAt,
        clearedByStaffProfileId: c.clearedByStaffProfileId,
        clearedByName: staffName(trip.tenantId, c.clearedByStaffProfileId),
        exceptedPeople: c.exceptedPeople,
        reason: c.reason,
      }));
    await appendAudit(ctx.viewer, {
      module: "M66",
      action: "m66.journeyException.read",
      targetType: "trip",
      targetId: trip.id,
      fields: ["reason"],
    });
    const res = ok(JourneyExceptionsSchema, {
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      items,
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  }),
  writeM66("post", "/trips/:id/journey/plan", MANAGE, savePlan),
  writeM66("post", "/trip-journey-marks", RECORD, recordMark),
  writeM66("post", "/trip-journey-clearances", RECORD, recordClearance),
];
