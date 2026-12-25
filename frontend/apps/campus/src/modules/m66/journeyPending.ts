import type {
  JourneyClearanceInput,
  JourneyMarkInput,
  JourneyPersonKind,
  JourneyPersonState,
  JourneyView,
} from "@nexus/contracts";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import { useServices } from "@nexus/services";
import { useEffect, useState } from "react";

/** Journey writes made on this device that still wait in the outbox (O-2), oldest first. */
export interface PendingJourneyWrites {
  readonly marks: readonly JourneyMarkInput[];
  readonly clearances: readonly JourneyClearanceInput[];
}

const NONE: PendingJourneyWrites = { marks: [], clearances: [] };

export const personKey = (checkpointId: string, kind: JourneyPersonKind, refId: string) =>
  JSON.stringify([checkpointId, kind, refId]);

/** Reads the viewer's own waiting marks and clearances of one trip from the outbox itself. */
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
  const waiting = new Set<string>();
  if (marks.length === 0 && clearances.length === 0) return { view, waiting };

  const checkpoints = view.checkpoints.map((cp) => {
    const people = cp.people.map((person) => {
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
    });
    let clearance: Pick<JourneyClearanceInput, "clearedAt" | "exceptedPeople"> | null =
      cp.clearance;
    for (const row of clearances) {
      if (row.checkpointId !== cp.id) continue;
      if (clearance && Date.parse(row.clearedAt) < Date.parse(clearance.clearedAt)) continue;
      clearance = row;
      waiting.add(cp.id);
    }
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
      people,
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
