import type { Trip } from "@nexus/contracts";
import { ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";

export type MockConsentState = "given" | "refused" | "missing";

/** Latest decision of each current guardian, or of the adult learner; one refusal or withdrawal counts as no. */
export function mockConsentStates(
  trip: Trip,
  learnerIds: readonly string[],
  version = trip.currentVersion,
): Map<string, MockConsentState> {
  const { tenantId } = trip;
  const today = tenantDate(tenantId);
  const learners = new Map(ofTenant(mockDb.learners, tenantId).map((l) => [l.id, l.personId]));
  const people = new Map(ofTenant(mockDb.people, tenantId).map((p) => [p.id, p]));
  const consents = ofTenant(mockDb.tripConsents, tenantId)
    .filter((c) => c.tripId === trip.id && c.tripVersion === version)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  return new Map(
    learnerIds.map((learnerId) => {
      const person = people.get(learners.get(learnerId) ?? "");
      const latest = new Map<string, string>();
      for (const c of consents) {
        if (c.learnerId !== learnerId || person?.retentionState !== "active") continue;
        const signs = person.isMinor
          ? ofTenant(mockDb.guardianRelationships, tenantId).some(
              (r) =>
                r.learnerPersonId === person.id &&
                r.guardianPersonId === c.guardianPersonId &&
                r.effectiveFrom <= today &&
                (r.effectiveTo === null || r.effectiveTo >= today),
            )
          : c.guardianPersonId === person.id;
        if (signs) latest.set(c.guardianPersonId, c.decision);
      }
      const decisions = [...latest.values()];
      if (decisions.length === 0) return [learnerId, "missing"] as const;
      return [learnerId, decisions.every((d) => d === "given") ? "given" : "refused"] as const;
    }),
  );
}
