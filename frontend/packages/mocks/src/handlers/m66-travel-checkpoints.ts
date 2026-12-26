import type { Trip, TripBusStopInput } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { groupsStore } from "./m66-groups-store";
import { journeyStore, type StoredCheckpoint } from "./m66-journey-store";
import { movementsStore } from "./m66-movements-store";
import { travelStore } from "./m66-travel-store";
import { newId } from "./write";

/** Positions from 100 up belong to the overnight checks. */
const PLAN_LIMIT = 100;

const ofPlan = (trip: Trip) => (row: { tripId: string; tripVersion: number }) =>
  row.tripId === trip.id && row.tripVersion === trip.currentVersion;

function plan(trip: Trip): StoredCheckpoint[] {
  return journeyStore()
    .checkpoints.filter((c) => ofPlan(trip)(c) && c.position < PLAN_LIMIT)
    .sort((a, b) => a.position - b.position);
}

/** Before the first later point, but never before the departure or a count that is already cleared. */
function create(trip: Trip, stop: TripBusStopInput): string {
  const js = journeyStore();
  const points = plan(trip);
  if ((points.at(-1)?.position ?? -1) + 1 >= PLAN_LIMIT) throw new ApiFailure("conflict");
  const cleared = new Set(js.clearances.map((c) => c.checkpointId));
  let floor = 0;
  points.forEach((cp, i) => {
    if (cp.kind === "departure" || cleared.has(cp.id)) floor = i + 1;
  });
  const next = points.find(
    (cp, i) =>
      i >= floor &&
      (cp.plannedAt === null
        ? cp.kind === "return"
        : Date.parse(cp.plannedAt) > Date.parse(stop.plannedAt)),
  );
  const position = next?.position ?? (points.at(-1)?.position ?? -1) + 1;
  for (const cp of points) if (cp.position >= position) cp.position += 1;
  const id = newId("trip-checkpoint");
  js.checkpoints.push({
    id,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    position,
    kind: "stop",
    name: stop.place,
    place: stop.place,
    plannedAt: stop.plannedAt,
  });
  return id;
}

function used(checkpointId: string): boolean {
  const js = journeyStore();
  const ms = movementsStore();
  const at = (row: { checkpointId: string | null }) => row.checkpointId === checkpointId;
  return (
    travelStore().stops.some(at) ||
    js.marks.some(at) ||
    js.clearances.some(at) ||
    groupsStore().studentMarks.some(at) ||
    ms.movements.some(at) ||
    ms.cases.some((c) => at(c) || c.lastConfirmedCheckpointId === checkpointId) ||
    ms.actions.some(at)
  );
}

const stopKey = (s: { kind: string; place: string; plannedAt: string | null }) =>
  JSON.stringify([s.kind, s.place, s.plannedAt === null ? null : Date.parse(s.plannedAt)]);

/** Replace one bus's stops. An unchanged stop keeps its count point; two buses at one stop share it. */
export function replaceMockStops(trip: Trip, busId: string, stops: readonly TripBusStopInput[]) {
  const ts = travelStore();
  const js = journeyStore();
  const linked = new Map(
    ts.stops
      .filter((s) => ofPlan(trip)(s) && s.checkpointId !== null)
      .map((s) => [stopKey(s), s.checkpointId!]),
  );
  const before = new Set(
    ts.stops.filter((s) => s.busId === busId && s.checkpointId).map((s) => s.checkpointId!),
  );
  ts.stops = ts.stops.filter((s) => s.busId !== busId);
  stops.forEach((s, position) => {
    let checkpointId: string | null = null;
    if (s.createCheckpoint) {
      checkpointId = linked.get(stopKey(s)) ?? create(trip, s);
      linked.set(stopKey(s), checkpointId);
    }
    ts.stops.push({
      id: newId("trip-bus-stop"),
      tenantId: trip.tenantId,
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      busId,
      position,
      kind: s.kind,
      place: s.place,
      plannedAt: s.plannedAt,
      minutes: s.minutes,
      checkpointId,
    });
  });
  // A point that already holds a count or a movement stays in the plan.
  js.checkpoints = js.checkpoints.filter((c) => !before.has(c.id) || used(c.id));
}

/** Point each stop at the same count point after the journey plan was rewritten. */
export function relinkMockStops(trip: Trip, old: readonly StoredCheckpoint[]) {
  const was = new Map(old.map((c) => [c.id, stopKey(c)]));
  const now = new Map(plan(trip).map((c) => [stopKey(c), c.id]));
  for (const s of travelStore().stops) {
    if (!ofPlan(trip)(s) || s.checkpointId === null) continue;
    const key = was.get(s.checkpointId);
    if (key !== undefined) s.checkpointId = now.get(key) ?? null;
  }
}
