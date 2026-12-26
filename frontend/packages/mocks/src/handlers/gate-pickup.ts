import {
  GateAttemptSchema,
  GateReleaseSchema,
  GateReceiptSchema,
  GatePickupSchema,
  pageSchema,
  type GatePickupRow,
  type Learner,
} from "@nexus/contracts";
import { ApiFailure, tenantDate, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { latestMarks } from "./latest-marks";
import { allowedAt } from "./m02Granting";
import { tenantRow, input } from "./m52-trip-writes";
import { get, list, ok } from "./route";
import { writeRoute, appendAudit, newId } from "./write";

const access = { module: "M60", permission: "m60.pickup.verify" } as const;
const releases = new WeakMap<Learner, string>();
const attempts = new WeakMap<Learner, Map<string, string>>();
/** Handed over today, at the gate or by the early years team. */
export const collectedToday = (learner: Learner, tenantId: string, day: string): boolean =>
  releases.get(learner) === day ||
  ofTenant(mockDb.pickupChecks, tenantId).some(
    (c) =>
      c.learnerId === learner.id &&
      c.date === day &&
      c.kind === "pick_up" &&
      c.outcome === "released",
  );
function rows(viewer: Viewer): GatePickupRow[] {
  const { tenantId, personId } = viewer;
  const day = tenantDate(tenantId);
  if (
    !ofTenant(mockDb.roleProfiles, tenantId).some(
      (p) =>
        p.kind === "staff" &&
        p.personId === personId &&
        p.status === "active" &&
        p.effectiveFrom <= day &&
        (!p.effectiveTo || p.effectiveTo >= day),
    )
  )
    throw new ApiFailure("forbidden");
  return ofTenant(mockDb.learners, tenantId)
    .filter(
      (l) =>
        l.status === "enrolled" &&
        l.retentionState === "active" &&
        allowedAt(viewer, access.permission, l.institutionId, l.campusId),
    )
    .map((l) => {
      const collected = collectedToday(l, tenantId, day);
      const blocked = ofTenant(mockDb.gateRestrictions, tenantId).some(
        (r) => r.learnerId === l.id && r.activeFrom <= day && (!r.activeTo || r.activeTo >= day),
      );
      const relations = ofTenant(mockDb.guardianRelationships, tenantId).filter(
        (g) =>
          g.learnerPersonId === l.personId &&
          g.effectiveFrom <= day &&
          (!g.effectiveTo || g.effectiveTo >= day),
      );
      const guardians =
        collected || blocked
          ? []
          : relations
              .filter(
                (g) =>
                  g.parentalResponsibility &&
                  g.pickupRight === "allowed" &&
                  !relations.some(
                    (r) => r.guardianPersonId === g.guardianPersonId && r.pickupRight !== "allowed",
                  ),
              )
              .map((g) => ({
                id: g.guardianPersonId,
                name: tenantRow(mockDb.people, tenantId, g.guardianPersonId).legalName,
              }));
      const zone = tenantRow(mockDb.institutions, tenantId, l.institutionId).locale.timeZone;
      const date = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
      const entries = ofTenant(mockDb.gateLogEntries, tenantId);
      const moves = entries.filter(
        (e) =>
          e.subjectKind === "learner" &&
          e.subjectRefId === l.roleProfileId &&
          date.format(new Date(e.at)) === day &&
          !entries.some((c) => c.correctsEntryId === e.id),
      );
      const missingPass = moves.some(
        (e) =>
          e.direction === "out" &&
          !ofTenant(mockDb.outPasses, tenantId).some(
            (p) => p.learnerId === l.id && p.leftAt === e.at,
          ),
      );
      const missingClass =
        moves.some((e) => e.direction === "in") &&
        !latestMarks(ofTenant(mockDb.attendanceMarks, tenantId)).some(
          (m) =>
            m.learnerId === l.id &&
            ["present", "late"].includes(m.status) &&
            ofTenant(mockDb.attendanceSessions, tenantId).some(
              (s) => s.id === m.sessionId && s.date === day && s.status !== "open",
            ),
        );
      const groups = ofTenant(mockDb.enrolments, tenantId)
        .filter(
          (e) =>
            e.learnerId === l.id &&
            e.status === "active" &&
            e.effectiveFrom <= day &&
            (!e.effectiveTo || e.effectiveTo >= day),
        )
        .map((e) => e.classGroupId);
      const offerings = ofTenant(mockDb.subjectOfferings, tenantId).filter((o) =>
        groups.includes(o.classGroupId),
      );
      const weekday = new Date(day).getUTCDay() || 7;
      const dismissal =
        ofTenant(mockDb.timetableSlots, tenantId)
          .filter((s) => {
            const calendar = ofTenant(mockDb.calendars, tenantId).find(
              (a) => a.id === s.academicYearId,
            );
            return (
              calendar &&
              calendar.startsOn <= day &&
              day <= calendar.endsOn &&
              !calendar.holidays.some((h) => h.date === day) &&
              (!s.periodId ||
                calendar.periods.some(
                  (p) => p.id === s.periodId && p.startsOn <= day && day <= p.endsOn,
                )) &&
              s.weekday === weekday &&
              !mockDb.draftSlots.includes(s.id) &&
              s.effectiveFrom <= day &&
              (!s.effectiveTo || s.effectiveTo >= day) &&
              offerings.some((o) => o.id === s.subjectOfferingId)
            );
          })
          .map((s) => s.end)
          .sort()
          .at(-1) ?? null;
      const time = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date());
      return {
        learnerId: l.id,
        name: tenantRow(mockDb.people, tenantId, l.personId).legalName,
        day,
        guardians,
        collected,
        missingPass,
        missingClass,
        overdue: !collected && dismissal !== null && time > dismissal + ":00",
        dismissal,
      };
    });
}

function record(release: boolean) {
  return writeRoute(
    "post",
    release ? "/gate-pickups/release" : "/gate-pickups/attempt",
    access,
    async (ctx) => {
      const json: unknown = await ctx.request.json();
      const data = release ? input(GateReleaseSchema, json) : input(GateAttemptSchema, json);
      const row = rows(ctx.viewer).find((r) => r.learnerId === data.learnerId);
      if (!row) throw new ApiFailure("not_found");
      const learner = tenantRow(mockDb.learners, ctx.viewer.tenantId, row.learnerId);
      const seen = attempts.get(learner) ?? new Map<string, string>();
      const key = JSON.stringify([ctx.viewer.personId, data.deviceId, data.day]);
      if (seen.has(data.clientId)) {
        if (release || seen.get(data.clientId) !== key) throw new ApiFailure("conflict");
        return ok(GateReceiptSchema, { released: false, collected: row.collected });
      }
      if (data.day > row.day) throw new ApiFailure("conflict");
      if (release) {
        const choice = input(GateReleaseSchema, json);
        if (
          choice.day !== row.day ||
          choice.dismissal !== row.dismissal ||
          !row.guardians.some((g) => g.id === choice.guardianId)
        )
          throw new ApiFailure("conflict");
        releases.set(learner, row.day);
      }
      seen.set(data.clientId, release ? "released" : key);
      attempts.set(learner, seen);
      await appendAudit(ctx.viewer, {
        module: "M60",
        action: release ? "m60.gatePickup.released" : "m60.gatePickup.attempted",
        targetType: "gatePickup",
        targetId: newId("gatePickup"),
        fields: ["learnerId", "day", "guardianId"],
      });
      return ok(GateReceiptSchema, { released: release, collected: release || row.collected });
    },
  );
}
export const gatePickupHandlers = [
  get("/gate-pickups", access, (ctx) => list(ctx, rows(ctx.viewer), pageSchema(GatePickupSchema))),
  record(false),
  record(true),
];
