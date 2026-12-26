import {
  MissingSettingInputSchema,
  TripMissingActionInputSchema,
  TripMissingEscalateInputSchema,
  TripMovementInputSchema,
  TripMovementsViewSchema,
  type Trip,
  type TripMovementInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { input } from "./m53-writes";
import { canManageGroups } from "./m66-groups-store";
import { journeyParticipants, journeyStore, scopedJourneyTrip } from "./m66-journey-store";
import {
  buildMovementsView,
  m85Enabled,
  movementsStore,
  verifyMockCollector,
  type StoredMissingAction,
  type StoredMovement,
} from "./m66-movements-store";
import { RECORD, writeM66, type Context, type RunResult } from "./m66-writes";
import { get, ok } from "./route";
import { json, newId } from "./write";

const READ = { module: "M66", permission: "m66.trips.read" } as const;

function updateSetting(ctx: Context): RunResult {
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.id, { record: true });
  if (!canManageGroups(ctx.viewer, trip)) throw new ApiFailure("forbidden");
  if (["completed", "cancelled"].includes(trip.status)) throw new ApiFailure("conflict");
  const body = input(MissingSettingInputSchema, ctx.raw);
  movementsStore().settings.set(trip.id, body.missingAlertMinutes);
  return {
    body: buildMovementsView(ctx.viewer, trip, staffId),
    audits: [
      { targetType: "tripMovementSetting", targetId: trip.id, fields: ["missingAlertMinutes"] },
    ],
    apply: () => undefined,
  };
}

/** A learner who left school with the trip leaves it only by handover or hospital, and only once. */
function requireRealExit(trip: Trip, body: TripMovementInput) {
  if (body.personKind !== "learner") return;
  const js = journeyStore();
  if (body.kind === "not_travelling") {
    const points = js.checkpoints.filter(
      (c) => c.tripId === trip.id && c.tripVersion === trip.currentVersion,
    );
    const left = points.find(
      (c) => c.kind === "departure" && js.clearances.some((row) => row.checkpointId === c.id),
    );
    const later = new Set(
      points.filter((c) => left && c.position >= left.position).map((c) => c.id),
    );
    if (
      js.marks.some(
        (m) =>
          m.personKind === "learner" &&
          m.personRefId === body.personRefId &&
          m.status === "present" &&
          later.has(m.checkpointId),
      )
    )
      throw new ApiFailure("conflict");
  }
  if (body.kind === "handed_over") {
    const latest = movementsStore()
      .movements.filter(
        (m) =>
          m.tripId === trip.id &&
          m.tripVersion === trip.currentVersion &&
          m.personKind === "learner" &&
          m.personRefId === body.personRefId &&
          Date.parse(m.recordedAt) <= Date.parse(body.recordedAt),
      )
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))[0];
    if (latest?.kind === "handed_over" || latest?.kind === "not_travelling")
      throw new ApiFailure("conflict");
  }
}

function recordMovement(ctx: Context): RunResult | Response {
  const body = input(TripMovementInputSchema, ctx.raw);
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, body.tripId, { record: true });
  const ms = movementsStore();
  const existing = ms.movements.find(
    (m) => m.tenantId === ctx.tenantId && m.clientId === body.clientId,
  );
  if (existing) {
    scopedJourneyTrip(ctx.viewer, existing.tripId, { record: true });
    if (
      existing.tripId !== trip.id ||
      existing.tripVersion !== body.tripVersion ||
      existing.checkpointId !== body.checkpointId ||
      existing.personKind !== body.personKind ||
      existing.personRefId !== body.personRefId ||
      existing.kind !== body.kind ||
      existing.collectorKind !== (body.collectorKind ?? null) ||
      existing.collectorRefId !== (body.collectorRefId ?? null) ||
      existing.verification !== (body.verification ?? null) ||
      existing.accompanyingStaffProfileId !== (body.accompanyingStaffProfileId ?? null) ||
      existing.recordedAt !== body.recordedAt ||
      existing.recordedByStaffProfileId !== ctx.staffId ||
      existing.deviceId !== (body.deviceId ?? null)
    ) {
      throw new ApiFailure("conflict");
    }
    return json(buildMovementsView(ctx.viewer, trip, staffId), 200);
  }
  if (
    Date.parse(body.recordedAt) > Date.parse(ctx.now) ||
    // Before the trip is confirmed, a learner without consent can only be recorded as not travelling.
    !(
      ["confirmed", "running"].includes(trip.status) ||
      (trip.status === "open_for_consent" && body.kind === "not_travelling")
    ) ||
    body.tripVersion !== trip.currentVersion
  ) {
    throw new ApiFailure("conflict");
  }
  const cp = journeyStore().checkpoints.find(
    (c) => c.id === body.checkpointId && c.tripId === trip.id,
  );
  if (!cp) throw new ApiFailure("not_found");
  if (cp.tripVersion !== trip.currentVersion) throw new ApiFailure("conflict");
  const roster = new Set(journeyParticipants(trip).map((p) => `${p.kind}:${p.refId}`));
  if (!roster.has(`${body.personKind}:${body.personRefId}`)) throw new ApiFailure("conflict");
  requireRealExit(trip, body);

  if (body.kind === "handed_over") {
    const learner = ofTenant(mockDb.learners, ctx.tenantId).find((l) => l.id === body.personRefId);
    const person = learner
      ? ofTenant(mockDb.people, ctx.tenantId).find((p) => p.id === learner.personId)
      : undefined;
    if (!person || person.retentionState !== "active") {
      throw new ApiFailure("invalid_request", [{ path: "personRefId", message: "Invalid field" }]);
    }
    if (body.collectorKind === "self") {
      if (person.isMinor) {
        throw new ApiFailure("invalid_request", [
          { path: "collectorKind", message: "Invalid field" },
        ]);
      }
    } else if (body.collectorKind === "guardian" || body.collectorKind === "authorised_person") {
      verifyMockCollector(
        ctx.tenantId,
        body.personRefId,
        body.collectorKind,
        body.collectorRefId!,
        body.recordedAt,
      );
      // A late or back-dated entry must not get round a restriction added since.
      verifyMockCollector(
        ctx.tenantId,
        body.personRefId,
        body.collectorKind,
        body.collectorRefId!,
        ctx.now,
        true,
      );
    }
  } else if (body.kind === "hospital") {
    const staffSet = new Set([trip.leaderStaffProfileId, ...trip.staffStaffProfileIds]);
    if (!body.accompanyingStaffProfileId || !staffSet.has(body.accompanyingStaffProfileId)) {
      throw new ApiFailure("conflict");
    }
  }

  const row: StoredMovement = {
    id: newId("trip-movement"),
    tenantId: ctx.tenantId,
    tripId: trip.id,
    tripVersion: body.tripVersion,
    checkpointId: body.checkpointId,
    personKind: body.personKind,
    personRefId: body.personRefId,
    kind: body.kind,
    collectorKind: body.collectorKind ?? null,
    collectorRefId: body.collectorRefId ?? null,
    verification: body.verification ?? null,
    accompanyingStaffProfileId: body.accompanyingStaffProfileId ?? null,
    recordedAt: body.recordedAt,
    recordedByStaffProfileId: ctx.staffId!,
    clientId: body.clientId,
    deviceId: body.deviceId ?? null,
  };
  ms.movements.push(row);
  return {
    body: buildMovementsView(ctx.viewer, trip, staffId),
    status: 201,
    audits: [
      {
        targetType: "tripMovement",
        targetId: row.id,
        fields: ["tripId", "tripVersion", "checkpointId", "personKind", "kind", "recordedAt"],
      },
    ],
    apply: () => undefined,
  };
}

function recordMissingAction(ctx: Context): RunResult | Response {
  const body = input(TripMissingActionInputSchema, ctx.raw);
  const ms = movementsStore();
  const existing = ms.actions.find(
    (a) => a.tenantId === ctx.tenantId && a.clientId === body.clientId,
  );
  if (existing) {
    const c = ms.cases.find((row) => row.id === existing.caseId && row.tenantId === ctx.tenantId);
    if (!c) throw new ApiFailure("not_found");
    const { trip, staffId } = scopedJourneyTrip(ctx.viewer, c.tripId, { record: true });
    if (
      existing.caseId !== ctx.id ||
      existing.kind !== body.kind ||
      existing.actorStaffProfileId !== ctx.staffId ||
      existing.at !== body.at ||
      existing.checkpointId !== (body.checkpointId ?? null) ||
      existing.deviceId !== (body.deviceId ?? null)
    ) {
      throw new ApiFailure("conflict");
    }
    return json(buildMovementsView(ctx.viewer, trip, staffId), 200);
  }
  const c = ms.cases.find((row) => row.id === ctx.id && row.tenantId === ctx.tenantId);
  if (!c) throw new ApiFailure("not_found");
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, c.tripId, { record: true });
  if (Date.parse(body.at) > Date.parse(ctx.now) || Date.parse(body.at) < Date.parse(c.openedAt)) {
    throw new ApiFailure("conflict");
  }
  const acts = ms.actions.filter((a) => a.caseId === c.id);
  if (acts.some((a) => a.kind === "closed_found" || a.kind === "closed_emergency")) {
    throw new ApiFailure("conflict");
  }
  let emergencyEventId: string | null = null;
  if (body.kind === "family_call_claimed") {
    if (acts.some((a) => a.kind === "family_call_claimed" || a.kind === "family_call_made")) {
      throw new ApiFailure("conflict");
    }
  } else if (body.kind === "family_call_made") {
    const claimed = acts.find((a) => a.kind === "family_call_claimed");
    if (
      !claimed ||
      claimed.actorStaffProfileId !== ctx.staffId ||
      acts.some((a) => a.kind === "family_call_made")
    ) {
      throw new ApiFailure("conflict");
    }
  } else if (body.kind === "closed_found") {
    const cp = journeyStore().checkpoints.find(
      (x) => x.id === body.checkpointId && x.tripId === trip.id && x.tripVersion === c.tripVersion,
    );
    if (!cp) throw new ApiFailure("not_found");
  } else if (body.kind === "closed_emergency") {
    const linked = acts.find((a) => a.kind === "emergency_linked");
    if (!linked?.emergencyEventId) throw new ApiFailure("conflict");
    emergencyEventId = linked.emergencyEventId;
  }
  const row: StoredMissingAction = {
    id: newId("trip-missing-action"),
    tenantId: ctx.tenantId,
    caseId: c.id,
    kind: body.kind,
    actorStaffProfileId: ctx.staffId!,
    at: body.at,
    checkpointId: body.checkpointId ?? null,
    emergencyEventId,
    clientId: body.clientId,
    deviceId: body.deviceId ?? null,
  };
  ms.actions.push(row);
  return {
    body: buildMovementsView(ctx.viewer, trip, staffId),
    status: 201,
    audits: [
      { targetType: "tripMissingCaseAction", targetId: row.id, fields: ["caseId", "kind", "at"] },
    ],
    apply: () => undefined,
  };
}

function escalateMissingCase(ctx: Context): RunResult {
  if (!m85Enabled(ctx.tenantId) || !ctx.viewer.permissions.has("m85.emergency.manage")) {
    throw new ApiFailure("forbidden");
  }
  const body = input(TripMissingEscalateInputSchema, ctx.raw);
  const ms = movementsStore();
  const c = ms.cases.find((row) => row.id === ctx.id && row.tenantId === ctx.tenantId);
  if (!c) throw new ApiFailure("not_found");
  const { trip, staffId } = scopedJourneyTrip(ctx.viewer, c.tripId, { record: true });
  const acts = ms.actions.filter((a) => a.caseId === c.id);
  if (acts.some((a) => ["closed_found", "closed_emergency", "emergency_linked"].includes(a.kind))) {
    throw new ApiFailure("conflict");
  }
  let em = ofTenant(mockDb.emergencyEvents, ctx.tenantId).find(
    (e) => e.status === "active" && (e.campusId === null || e.campusId === trip.campusId),
  );
  if (!em) {
    em = {
      id: newId("emergency-event"),
      tenantId: ctx.tenantId,
      campusId: trip.campusId,
      kind: "other",
      mode: "real",
      title: "Trip missing person emergency",
      status: "active",
      startedAt: ctx.now,
      endedAt: null,
      startedByStaffProfileId: ctx.staffId!,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    mockDb.emergencyEvents.push(em);
  }
  const row: StoredMissingAction = {
    id: newId("trip-missing-action"),
    tenantId: ctx.tenantId,
    caseId: c.id,
    kind: "emergency_linked",
    actorStaffProfileId: ctx.staffId!,
    at: ctx.now,
    checkpointId: null,
    emergencyEventId: em.id,
    clientId: body.clientId,
    deviceId: body.deviceId ?? null,
  };
  ms.actions.push(row);
  return {
    body: buildMovementsView(ctx.viewer, trip, staffId),
    audits: [
      {
        targetType: "tripMissingCaseAction",
        targetId: row.id,
        fields: ["caseId", "kind", "emergencyEventId", "at"],
      },
    ],
    apply: () => undefined,
  };
}

export const m66MovementsHandlers = [
  get("/trips/:id/movements", READ, (ctx) => {
    const { trip, staffId } = scopedJourneyTrip(ctx.viewer, ctx.params["id"]);
    return ok(TripMovementsViewSchema, buildMovementsView(ctx.viewer, trip, staffId));
  }),
  writeM66("post", "/trips/:id/missing-setting", RECORD, updateSetting),
  writeM66("post", "/trip-movements", RECORD, recordMovement),
  writeM66("post", "/trip-missing-cases/:id/actions", RECORD, recordMissingAction),
  writeM66("post", "/trip-missing-cases/:id/escalate", RECORD, escalateMissingCase),
];
