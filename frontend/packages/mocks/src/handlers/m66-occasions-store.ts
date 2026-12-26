import {
  DayAwaySchema,
  TripOccasionSyncSchema,
  type AttendanceSession,
  type DayAway,
  type LinkedTripOccasionKind,
  type Trip,
  type TripOccasionKind,
  type TripOccasionSync,
} from "@nexus/contracts";
import { ApiFailure, entitled, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { journeyStore } from "./m66-journey-store";
import { movementsStore } from "./m66-movements-store";
import { mockConsentStates } from "./m66-consents-store";
import { managedTripIds } from "./m66";
import { learnersAt } from "./places";

const M66_MANAGE = "m66.trips.manage";
const M64_READ = "m64.events.read";
const M64_MANAGE = "m64.events.manage";
const M65_READ = "m65.sports.read";
const M21_READ = "m21.exams.read";

export interface ResolvedSource {
  occasionKind: LinkedTripOccasionKind;
  sourceRefId: string;
  sourceTitle: string;
  sourceStatus: string;
  sourceCancelled: boolean;
  campusId: string | null;
  suggestedTitle: string;
  suggestedDestination: string;
  suggestedDepartsAt: string;
  suggestedReturnsAt: string;
  learnerIds: string[];
  /** Learners of the source that this viewer may not see; never named. */
  hiddenLearnerIds: string[];
}

export function occasionLearnerNames(tenantId: string, ids: readonly string[]) {
  const people = new Map(
    ofTenant(mockDb.people, tenantId).map((p) => [p.id, p.preferredName || p.legalName]),
  );
  const learners = new Map(ofTenant(mockDb.learners, tenantId).map((l) => [l.id, l]));
  return ids
    .filter((id) => learners.has(id))
    .map((learnerId) => ({
      learnerId,
      name: people.get(learners.get(learnerId)!.personId) ?? learnerId,
    }));
}

function sourceMeta(kind: LinkedTripOccasionKind): { module: "M64" | "M65" | "M21"; perm: string } {
  if (kind === "event") return { module: "M64", perm: M64_READ };
  if (kind === "match") return { module: "M65", perm: M65_READ };
  return { module: "M21", perm: M21_READ };
}

export function localToUtcIso(dateStr: string, hhmm: string, timeZone: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(guess));
  const getPart = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    getPart("year"),
    getPart("month") - 1,
    getPart("day"),
    getPart("hour") % 24,
    getPart("minute"),
    0,
  );
  return new Date(guess - (asUtc - guess)).toISOString();
}

function firstCampus(viewer: Viewer, institutionId?: string): string | null {
  const campuses = ofTenant(mockDb.campuses, viewer.tenantId).filter(
    (c) => !institutionId || c.institutionId === institutionId,
  );
  const allowed = campuses.find((c) => allowedAt(viewer, M66_MANAGE, c.institutionId, c.id));
  return allowed?.id ?? campuses[0]?.id ?? null;
}

function resolveEvent(viewer: Viewer, sourceId: string): ResolvedSource {
  const event = ofTenant(mockDb.campusEvents, viewer.tenantId).find((e) => e.id === sourceId);
  if (!event) throw new ApiFailure("not_found");
  if (event.status === "draft" && !viewer.permissions.has(M64_MANAGE)) {
    throw new ApiFailure("not_found");
  }
  if (event.campusId !== null) {
    const campus = ofTenant(mockDb.campuses, viewer.tenantId).find((c) => c.id === event.campusId);
    if (!campus || !allowedAt(viewer, M64_READ, campus.institutionId, campus.id)) {
      throw new ApiFailure("forbidden");
    }
  }
  const regs = ofTenant(mockDb.eventRegistrations, viewer.tenantId).filter(
    (r) =>
      r.eventId === event.id &&
      r.attendeeKind === "learner" &&
      r.attendeeRefId !== null &&
      (r.status === "registered" || r.status === "attended"),
  );
  const learners = ofTenant(mockDb.learners, viewer.tenantId);
  const byPerson = new Map(learners.map((l) => [l.personId, l.id]));
  const profileToLearner = new Map(
    ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter((p) => p.kind === "learner" && byPerson.has(p.personId))
      .map((p) => [p.id, byPerson.get(p.personId)!]),
  );
  const learnerSet = new Set(learners.map((l) => l.id));
  const seen = new Set<string>();
  const learnerIds: string[] = [];
  for (const r of regs) {
    const ref = r.attendeeRefId!;
    const lid = profileToLearner.get(ref) ?? (learnerSet.has(ref) ? ref : undefined);
    if (lid && !seen.has(lid)) {
      seen.add(lid);
      learnerIds.push(lid);
    }
  }
  const visible = learnersAt(viewer, M64_READ);
  return {
    occasionKind: "event",
    sourceRefId: event.id,
    sourceTitle: event.title,
    sourceStatus: event.status,
    sourceCancelled: event.status === "cancelled",
    campusId: event.campusId ?? firstCampus(viewer),
    suggestedTitle: event.title.slice(0, 200),
    suggestedDestination: event.venue.slice(0, 200),
    suggestedDepartsAt: event.startsAt,
    suggestedReturnsAt: event.endsAt,
    learnerIds: learnerIds.filter((id) => visible.has(id)),
    hiddenLearnerIds: learnerIds.filter((id) => !visible.has(id)),
  };
}

function resolveMatch(viewer: Viewer, sourceId: string): ResolvedSource {
  const fixture = ofTenant(mockDb.sportFixtures, viewer.tenantId).find((f) => f.id === sourceId);
  if (!fixture) throw new ApiFailure("not_found");
  if (fixture.homeAway !== "away" && fixture.homeAway !== "neutral") {
    throw new ApiFailure("conflict");
  }
  const team = ofTenant(mockDb.sportTeams, viewer.tenantId).find((t) => t.id === fixture.teamId);
  if (!team) throw new ApiFailure("not_found");
  const visible = learnersAt(viewer, M65_READ);
  const squad = team.squad.map((m) => m.learnerId);
  const learnerIds = squad.filter((id) => visible.has(id));
  if (squad.length > 0 && learnerIds.length === 0) throw new ApiFailure("forbidden");
  const firstLrn = learnerIds[0]
    ? ofTenant(mockDb.learners, viewer.tenantId).find((l) => l.id === learnerIds[0])
    : undefined;
  const title = `${team.name} vs ${fixture.opponentName}`.slice(0, 200);
  const returnsAt = new Date(Date.parse(fixture.startsAt) + 3 * 3600_000).toISOString();
  return {
    occasionKind: "match",
    sourceRefId: fixture.id,
    sourceTitle: title,
    sourceStatus: fixture.status,
    sourceCancelled: fixture.status === "cancelled",
    campusId: firstLrn?.campusId ?? firstCampus(viewer),
    suggestedTitle: title,
    suggestedDestination: fixture.venue.slice(0, 200),
    suggestedDepartsAt: fixture.startsAt,
    suggestedReturnsAt: returnsAt,
    learnerIds,
    hiddenLearnerIds: squad.filter((id) => !visible.has(id)),
  };
}

function resolveExam(viewer: Viewer, sourceId: string): ResolvedSource {
  const exam = ofTenant(mockDb.exams, viewer.tenantId).find((e) => e.id === sourceId);
  if (!exam) throw new ApiFailure("not_found");
  const campuses = ofTenant(mockDb.campuses, viewer.tenantId).filter(
    (c) => c.institutionId === exam.institutionId,
  );
  if (
    !allowedAt(viewer, M21_READ, exam.institutionId, null) &&
    !campuses.some((c) => allowedAt(viewer, M21_READ, exam.institutionId, c.id))
  ) {
    throw new ApiFailure("forbidden");
  }
  const visible = learnersAt(viewer, M21_READ);
  const seen = new Set<string>();
  const learnerIds: string[] = [];
  for (const ht of ofTenant(mockDb.hallTickets, viewer.tenantId)) {
    if (ht.examId === exam.id && !ht.revoked && !seen.has(ht.learnerId)) {
      seen.add(ht.learnerId);
      if (visible.has(ht.learnerId)) learnerIds.push(ht.learnerId);
    }
  }
  const inst = ofTenant(mockDb.institutions, viewer.tenantId).find(
    (i) => i.id === exam.institutionId,
  );
  const tz = inst?.locale.timeZone ?? "UTC";
  const papers = ofTenant(mockDb.examPapers, viewer.tenantId)
    .filter((p) => p.examId === exam.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const departsAt = papers[0]
    ? localToUtcIso(papers[0].date, papers[0].start, tz)
    : localToUtcIso(exam.startsOn, "08:00", tz);
  let returnsAt = papers[papers.length - 1]
    ? localToUtcIso(papers[papers.length - 1]!.date, papers[papers.length - 1]!.end, tz)
    : localToUtcIso(exam.endsOn, "17:00", tz);
  if (Date.parse(returnsAt) <= Date.parse(departsAt)) {
    returnsAt = new Date(Date.parse(departsAt) + 3 * 3600_000).toISOString();
  }
  const firstLrn = learnerIds[0]
    ? ofTenant(mockDb.learners, viewer.tenantId).find((l) => l.id === learnerIds[0])
    : undefined;
  return {
    occasionKind: "exam",
    sourceRefId: exam.id,
    sourceTitle: exam.name,
    sourceStatus: exam.status,
    sourceCancelled: false,
    campusId: firstLrn?.campusId ?? firstCampus(viewer, exam.institutionId),
    suggestedTitle: exam.name.slice(0, 200),
    suggestedDestination: exam.name.slice(0, 200),
    suggestedDepartsAt: departsAt,
    suggestedReturnsAt: returnsAt,
    learnerIds,
    hiddenLearnerIds: [...seen].filter((id) => !visible.has(id)),
  };
}

export function resolveMockSource(
  viewer: Viewer,
  kind: LinkedTripOccasionKind,
  sourceId: string,
): ResolvedSource {
  const { module, perm } = sourceMeta(kind);
  if (!entitled(viewer.tenantId, module)) throw new ApiFailure("forbidden");
  if (!viewer.permissions.has(perm)) throw new ApiFailure("forbidden");
  if (kind === "event") return resolveEvent(viewer, sourceId);
  if (kind === "match") return resolveMatch(viewer, sourceId);
  return resolveExam(viewer, sourceId);
}

export function validateMockSourceLink(
  viewer: Viewer,
  kind: TripOccasionKind | undefined,
  sourceId: string | null | undefined,
  current?: Trip,
): void {
  // A link that stays the same was checked when it was made; its source may have changed since.
  if (current && current.occasionKind === kind && current.sourceRefId === sourceId) return;
  if (!kind || !["event", "match", "exam"].includes(kind)) return;
  if (!sourceId) throw new ApiFailure("conflict");
  resolveMockSource(viewer, kind as LinkedTripOccasionKind, sourceId);
}

export function fullTripScope(viewer: Viewer, trip: Trip): boolean {
  if (managedTripIds(viewer).has(trip.id)) return true;
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter((p) => p.kind === "staff" && p.personId === viewer.personId)
      .map((p) => p.id),
  );
  return (
    staffIds.has(trip.leaderStaffProfileId) ||
    trip.staffStaffProfileIds.some((id) => staffIds.has(id))
  );
}

export function buildSyncView(viewer: Viewer, trip: Trip): TripOccasionSync {
  const kind: TripOccasionKind = trip.occasionKind ?? "trip";
  const sourceRefId = trip.sourceRefId ?? null;
  if (!["event", "match", "exam"].includes(kind) || !sourceRefId) {
    return TripOccasionSyncSchema.parse({
      tripId: trip.id,
      occasionKind: kind,
      sourceRefId: null,
      sourceAvailable: false,
      sourceTitle: null,
      sourceStatus: null,
      sourceCancelled: false,
      addedLearners: [],
      removedLearners: [],
      canApply: false,
    });
  }
  try {
    const resolved = resolveMockSource(viewer, kind as LinkedTripOccasionKind, sourceRefId);
    const currentSet = new Set(trip.learnerIds);
    const sourceSet = new Set([...resolved.learnerIds, ...resolved.hiddenLearnerIds]);
    const addedIds = resolved.learnerIds.filter((id) => !currentSet.has(id));
    const removedIds = trip.learnerIds.filter((id) => !sourceSet.has(id));
    const canApply =
      managedTripIds(viewer).has(trip.id) &&
      (trip.status === "planning" || trip.status === "open_for_consent") &&
      resolved.learnerIds.length > 0 &&
      resolved.hiddenLearnerIds.length === 0 &&
      (addedIds.length > 0 || removedIds.length > 0);
    return TripOccasionSyncSchema.parse({
      tripId: trip.id,
      occasionKind: kind,
      sourceRefId,
      sourceAvailable: true,
      sourceTitle: resolved.sourceTitle,
      sourceStatus: resolved.sourceStatus,
      sourceCancelled: resolved.sourceCancelled,
      addedLearners: occasionLearnerNames(trip.tenantId, addedIds),
      removedLearners: occasionLearnerNames(trip.tenantId, removedIds),
      canApply,
    });
  } catch (error) {
    if (!(error instanceof ApiFailure)) throw error;
    return TripOccasionSyncSchema.parse({
      tripId: trip.id,
      occasionKind: kind,
      sourceRefId,
      sourceAvailable: false,
      sourceTitle: null,
      sourceStatus: null,
      sourceCancelled: false,
      addedLearners: [],
      removedLearners: [],
      canApply: false,
    });
  }
}

export function daysAwayForSession(
  viewer: Viewer,
  session: AttendanceSession,
  rosterIds: ReadonlySet<string>,
): DayAway[] {
  if (rosterIds.size === 0 || !entitled(viewer.tenantId, "M66")) return [];

  const cg = session.classGroupId
    ? ofTenant(mockDb.classGroups, viewer.tenantId).find((c) => c.id === session.classGroupId)
    : undefined;
  const campus = cg?.campusId
    ? ofTenant(mockDb.campuses, viewer.tenantId).find((c) => c.id === cg.campusId)
    : undefined;
  const inst = ofTenant(mockDb.institutions, viewer.tenantId).find(
    (i) => i.id === (cg?.institutionId ?? session.institutionId),
  );
  const tz = campus?.timeZone ?? inst?.locale.timeZone ?? "UTC";

  let sessionStartMs: number;
  let sessionEndMs: number;
  const slot =
    session.mode === "period" && session.timetableSlotId
      ? ofTenant(mockDb.timetableSlots, viewer.tenantId).find(
          (s) => s.id === session.timetableSlotId,
        )
      : undefined;
  if (slot) {
    sessionStartMs = Date.parse(localToUtcIso(session.date, slot.start, tz));
    sessionEndMs = Date.parse(localToUtcIso(session.date, slot.end, tz));
    if (sessionEndMs <= sessionStartMs) sessionEndMs += 24 * 3600_000;
  } else {
    sessionStartMs = Date.parse(localToUtcIso(session.date, "00:00", tz));
    const [y, m, d] = session.date.split("-").map(Number);
    const nextDate = new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
    sessionEndMs = Date.parse(localToUtcIso(nextDate, "00:00", tz));
  }

  const js = journeyStore();
  const ms = movementsStore();
  const suggested = new Set<string>();

  for (const trip of ofTenant(mockDb.trips, viewer.tenantId)) {
    if (trip.status !== "running" && trip.status !== "completed") continue;
    const ver = ofTenant(mockDb.tripVersions, viewer.tenantId).find(
      (v) => v.tripId === trip.id && v.version === trip.currentVersion,
    );
    if (!ver) continue;
    if (Date.parse(ver.departsAt) >= sessionEndMs || Date.parse(ver.returnsAt) <= sessionStartMs) {
      continue;
    }

    const candidates = trip.learnerIds.filter((lid) => rosterIds.has(lid));
    if (candidates.length === 0) continue;

    const consents = mockConsentStates(trip, candidates);

    const latestMov = new Map<string, string>();
    for (const m of ms.movements
      .filter(
        (row) =>
          row.tripId === trip.id &&
          row.tripVersion === trip.currentVersion &&
          row.personKind === "learner",
      )
      .sort(
        (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || a.id.localeCompare(b.id),
      )) {
      latestMov.set(m.personRefId, m.kind);
    }
    const openMissing = new Set<string>();
    for (const c of ms.cases) {
      if (
        c.tripId !== trip.id ||
        c.tripVersion !== trip.currentVersion ||
        c.personKind !== "learner"
      )
        continue;
      const closed = ms.actions.some(
        (a) => a.caseId === c.id && (a.kind === "closed_found" || a.kind === "closed_emergency"),
      );
      if (!closed) openMissing.add(c.personRefId);
    }

    const checkpoints = js.checkpoints.filter(
      (cp) => cp.tripId === trip.id && cp.tripVersion === trip.currentVersion,
    );
    const confirmed = new Set<string>();
    if (checkpoints.length > 0) {
      const byTime = (a: { at: string; id: string }, b: { at: string; id: string }) =>
        Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id);
      const onPlan = (row: { tripId: string; tripVersion: number }) =>
        row.tripId === trip.id && row.tripVersion === trip.currentVersion;
      const cleared = js.clearances
        .filter(onPlan)
        .map((c) => ({ at: c.clearedAt, id: c.id, checkpointId: c.checkpointId }))
        .sort(byTime)
        .at(-1);
      // By time, not by place in the plan: overnight checks are stored after the return.
      const latest = new Map<string, { status: string; at: string }>();
      const atLastCount = new Map<string, string>();
      for (const m of js.marks
        .filter((row) => onPlan(row) && row.personKind === "learner")
        .map((row) => ({ ...row, at: row.recordedAt }))
        .sort(byTime)) {
        latest.set(m.personRefId, m);
        if (cleared && m.checkpointId === cleared.checkpointId)
          atLastCount.set(m.personRefId, m.status);
      }
      for (const [lid, mark] of latest) {
        if (
          mark.status === "present" &&
          (!cleared ||
            atLastCount.get(lid) === "present" ||
            Date.parse(mark.at) >= Date.parse(cleared.at))
        )
          confirmed.add(lid);
      }
    } else {
      const lastCall = ofTenant(mockDb.tripRollCalls, viewer.tenantId)
        .filter((rc) => rc.tripId === trip.id)
        .sort(
          (a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt) || b.id.localeCompare(a.id),
        )[0];
      if (lastCall) {
        for (const m of lastCall.marks) {
          if (m.status === "present") confirmed.add(m.learnerId);
        }
      }
    }

    for (const lid of candidates) {
      if (consents.get(lid) !== "given") continue;
      const mov = latestMov.get(lid);
      if (mov === "not_travelling" || mov === "handed_over" || mov === "hospital") continue;
      if (openMissing.has(lid)) continue;
      if (!confirmed.has(lid)) continue;
      suggested.add(lid);
    }
  }

  return [...suggested]
    .sort()
    .map((learnerId) => DayAwaySchema.parse({ learnerId, suggestedStatus: "excused" }));
}
