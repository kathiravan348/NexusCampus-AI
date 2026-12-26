import type {
  JourneyClearanceInput,
  JourneyMarkInput,
  JourneyPersonKind,
  JourneyPersonState,
  JourneyView,
  TripMovementInput,
} from "@nexus/contracts";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import { useServices } from "@nexus/services";
import { useEffect, useState } from "react";

/** Journey writes made on this device that still wait in the outbox (O-2), oldest first. */
export interface PendingJourneyWrites {
  readonly marks: readonly JourneyMarkInput[];
  readonly clearances: readonly JourneyClearanceInput[];
  readonly movements: readonly TripMovementInput[];
}

const NONE: PendingJourneyWrites = { marks: [], clearances: [], movements: [] };

export const personKey = (checkpointId: string, kind: JourneyPersonKind, refId: string) =>
  JSON.stringify([checkpointId, kind, refId]);

/** Reads the viewer's own waiting marks, clearances and movements of one trip from the outbox itself. */
export function usePendingJourneyWrites(tripId: string): PendingJourneyWrites {
  const { db, scope } = useServices();
  const [pending, setPending] = useState<PendingJourneyWrites>(NONE);
  useEffect(() => {
    if (!scope) {
      setPending(NONE);
      return;
    }
    let active = true;
    const load = () => {
      void listOutbox(db, scope)
        .then((entries) => {
          if (!active) return;
          const own = entries.filter(
            (e) =>
              e.moduleId === "M66" &&
              (e.status === "pending" || e.status === "syncing") &&
              (e.payload as { tripId?: string }).tripId === tripId,
          );
          setPending({
            marks: own
              .filter((e) => e.operation === "journey.mark")
              .map((e) => e.payload as JourneyMarkInput),
            clearances: own
              .filter((e) => e.operation === "journey.clearance")
              .map((e) => e.payload as JourneyClearanceInput),
            movements: own
              .filter((e) => e.operation === "journey.movement")
              .map((e) => e.payload as TripMovementInput),
          });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope, tripId]);
  return pending;
}

const LEAVES: ReadonlySet<TripMovementInput["kind"]> = new Set([
  "not_travelling",
  "handed_over",
  "hospital",
]);

/** Who a checkpoint expects after the waiting movements, by the server's rule (`expected_at`). */
function expectedPeople(
  view: JourneyView,
  cp: JourneyView["checkpoints"][number],
  movements: readonly TripMovementInput[],
  clearedAt: string | null,
): readonly JourneyPersonState[] {
  const position = new Map(view.checkpoints.map((c) => [c.id, c.position]));
  let people: readonly JourneyPersonState[] = cp.people;
  for (const m of movements) {
    const from = position.get(m.checkpointId);
    if (from === undefined || from > cp.position) continue;
    if (clearedAt !== null && Date.parse(m.recordedAt) > Date.parse(clearedAt)) continue;
    const moved = [{ kind: m.personKind, refId: m.personRefId }];
    if (m.kind === "hospital" && m.accompanyingStaffProfileId)
      moved.push({ kind: "staff", refId: m.accompanyingStaffProfileId });
    for (const who of moved) {
      const same = (p: { kind: JourneyPersonKind; refId: string }) =>
        p.kind === who.kind && p.refId === who.refId;
      const now = people.find(same);
      if (LEAVES.has(m.kind)) {
        // Counted here first and left afterwards: still part of this count.
        const countedHere =
          m.kind !== "not_travelling" &&
          m.checkpointId === cp.id &&
          now?.recordedAt != null &&
          Date.parse(now.recordedAt) < Date.parse(m.recordedAt);
        if (!countedHere) people = people.filter((p) => !same(p));
      } else if (!now) {
        const known =
          view.checkpoints.flatMap((c) => c.people).find(same) ?? view.participants.find(same);
        if (known)
          people = [
            ...people,
            {
              ...known,
              status: "unmarked",
              recordedAt: null,
              recordedByStaffProfileId: null,
              recordedByName: null,
            },
          ];
      }
    }
  }
  return people;
}

/**
 * The server's view with this device's waiting writes on top, by the server's own rules: the latest mark wins and a
 * clearance holds only while everyone not present is named in it. `waiting` has checkpoint ids and `personKey`s.
 */
export function withPendingJourney(
  view: JourneyView,
  pending: PendingJourneyWrites,
): { readonly view: JourneyView; readonly waiting: ReadonlySet<string> } {
  const current = (row: { tripVersion: number }) => row.tripVersion === view.tripVersion;
  const marks = pending.marks.filter(current);
  const clearances = pending.clearances.filter(current);
  const order = new Map(view.checkpoints.map((c) => [c.id, c.position]));
  const movements = pending.movements
    .filter(current)
    .sort(
      (a, b) =>
        (order.get(a.checkpointId) ?? 0) - (order.get(b.checkpointId) ?? 0) ||
        Date.parse(a.recordedAt) - Date.parse(b.recordedAt),
    );
  const waiting = new Set<string>();
  if (marks.length === 0 && clearances.length === 0 && movements.length === 0)
    return { view, waiting };

  const checkpoints = view.checkpoints.map((cp) => {
    let clearance: Pick<JourneyClearanceInput, "clearedAt" | "exceptedPeople"> | null =
      cp.clearance;
    for (const row of clearances) {
      if (row.checkpointId !== cp.id) continue;
      if (clearance && Date.parse(row.clearedAt) < Date.parse(clearance.clearedAt)) continue;
      clearance = row;
      waiting.add(cp.id);
    }
    const marked = (person: JourneyPersonState) => {
      let next = person;
      for (const mark of marks) {
        if (
          mark.checkpointId !== cp.id ||
          mark.personKind !== person.kind ||
          mark.personRefId !== person.refId ||
          (next.recordedAt !== null && Date.parse(mark.recordedAt) < Date.parse(next.recordedAt))
        )
          continue;
        next = {
          ...next,
          status: mark.status,
          recordedAt: mark.recordedAt,
          recordedByStaffProfileId: null,
          recordedByName: null,
        };
        waiting.add(personKey(cp.id, person.kind, person.refId));
      }
      return next;
    };
    // Marks first: a person counted here before leaving stays in this count.
    const people = expectedPeople(
      view,
      { ...cp, people: cp.people.map(marked) },
      movements,
      clearance?.clearedAt ?? null,
    ).map(marked);
    const excepted = new Set(
      clearance?.exceptedPeople.map((p) => personKey(cp.id, p.kind, p.refId)),
    );
    const absent = people.filter((p) => p.status !== "present");
    const count = (members: readonly JourneyPersonState[]) => {
      const confirmedCount = members.filter((p) => p.status === "present").length;
      return {
        expectedCount: members.length,
        confirmedCount,
        missingCount: members.length - confirmedCount,
      };
    };
    return {
      ...cp,
      people: [...people],
      expectedCount: people.length,
      confirmedCount: people.length - absent.length,
      missingCount: absent.length,
      ...(cp.busCounts && {
        busCounts: cp.busCounts.map((b) => ({
          ...b,
          ...count(people.filter((p) => p.busId === b.busId)),
        })),
      }),
      ...(cp.groupCounts && {
        groupCounts: cp.groupCounts.map((g) => ({
          ...g,
          ...count(people.filter((p) => p.groupId === g.groupId)),
        })),
      }),
      ...(cp.unplacedCount && { unplacedCount: count(people.filter((p) => !p.busId)) }),
      cleared:
        clearance !== null && absent.every((p) => excepted.has(personKey(cp.id, p.kind, p.refId))),
    };
  });
  return { view: { ...view, planLocked: true, checkpoints }, waiting };
}
