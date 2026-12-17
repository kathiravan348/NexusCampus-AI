import {
  BehaviourIncidentSchema,
  BehaviourPointSchema,
  BehaviourSeveritySchema,
  CounsellingModeSchema,
  CounsellingSessionSchema,
  RiskDecisionSchema,
  RiskSignalSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  SafeguardingEntryKindSchema,
  SafeguardingStatusSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { TENANT } from "./ids";
import * as IDS from "./ids-stage6-wellbeing";
import { LEARNERS } from "./learner-records";
import { ROLE_PROFILES } from "./role-profiles";
import { BEHAVIOUR_INCIDENTS, BEHAVIOUR_POINTS } from "./wellbeing";
import {
  COUNSELLING_SESSIONS,
  RISK_SIGNALS,
  SAFEGUARDING_CASES,
  SAFEGUARDING_CHRONOLOGY,
} from "./wellbeing-2";

type Parser = { safeParse(value: unknown): { error?: unknown } };

const profiles = new Map(ROLE_PROFILES.map((p) => [p.id, p]));
const learners = new Map(LEARNERS.map((l) => [l.id, l]));
const cases = new Map(SAFEGUARDING_CASES.map((c) => [c.id, c]));
const sorted = (ids: readonly string[]) => [...ids].sort();
const staffOf = (id: string | null) =>
  id !== null && profiles.get(id)?.kind === "staff" ? profiles.get(id)?.tenantId : null;
const kinds = <T>(rows: readonly T[], pick: (row: T) => string) => new Set(rows.map(pick));

describe("Stage 6 M62 fixtures (NEX-539)", () => {
  it("parse with the M62 contracts and use the stable ids", () => {
    const sets: [Parser, readonly { id: string }[], Record<string, string>][] = [
      [BehaviourPointSchema, BEHAVIOUR_POINTS, IDS.BEHAVIOUR_POINT],
      [BehaviourIncidentSchema, BEHAVIOUR_INCIDENTS, IDS.BEHAVIOUR_INCIDENT],
      [CounsellingSessionSchema, COUNSELLING_SESSIONS, IDS.COUNSELLING_SESSION],
      [SafeguardingCaseSchema, SAFEGUARDING_CASES, IDS.SAFEGUARDING_CASE],
      [SafeguardingChronologyEntrySchema, SAFEGUARDING_CHRONOLOGY, IDS.SAFEGUARDING_ENTRY],
      [RiskSignalSchema, RISK_SIGNALS, IDS.RISK_SIGNAL],
    ];
    for (const [schema, rows, ids] of sets) {
      for (const row of rows) expect(schema.safeParse(row).error, row.id).toBeUndefined();
      expect(sorted(rows.map((r) => r.id))).toEqual(sorted(Object.values(ids)));
    }
    const clientIds = BEHAVIOUR_POINTS.map((r) => r.clientId);
    expect(new Set(clientIds).size).toBe(clientIds.length);
  });

  it("keep learners, staff and cases inside each row's tenant", () => {
    const single = [
      ...BEHAVIOUR_POINTS,
      ...COUNSELLING_SESSIONS,
      ...SAFEGUARDING_CASES,
      ...RISK_SIGNALS,
    ];
    for (const row of single)
      expect(learners.get(row.learnerId)?.tenantId, row.id).toBe(row.tenantId);
    for (const row of BEHAVIOUR_INCIDENTS) {
      for (const id of row.learnerIds)
        expect(learners.get(id)?.tenantId, row.id).toBe(row.tenantId);
      expect(staffOf(row.reportedByStaffProfileId), row.id).toBe(row.tenantId);
    }
    for (const row of BEHAVIOUR_POINTS)
      expect(staffOf(row.awardedByStaffProfileId), row.id).toBe(row.tenantId);
    for (const row of COUNSELLING_SESSIONS)
      expect(staffOf(row.counsellorStaffProfileId), row.id).toBe(row.tenantId);
    for (const row of SAFEGUARDING_CASES)
      expect(staffOf(row.leadStaffProfileId), row.id).toBe(row.tenantId);
    for (const row of RISK_SIGNALS) {
      if (row.decidedByStaffProfileId !== null)
        expect(staffOf(row.decidedByStaffProfileId), row.id).toBe(row.tenantId);
    }
  });

  it("escalate an incident to a case of one of its learners, and keep the chronology after the case opens", () => {
    const escalated = BEHAVIOUR_INCIDENTS.filter((r) => r.escalatedCaseId !== null);
    expect(escalated.length).toBeGreaterThan(0);
    for (const row of escalated) {
      const c = cases.get(row.escalatedCaseId ?? "");
      expect(c?.tenantId, row.id).toBe(row.tenantId);
      expect(row.learnerIds, row.id).toContain(c?.learnerId);
    }
    for (const row of SAFEGUARDING_CHRONOLOGY) {
      const c = cases.get(row.caseId);
      expect(c?.tenantId, row.id).toBe(row.tenantId);
      expect(Date.parse(row.at) >= Date.parse(c?.openedAt ?? ""), row.id).toBe(true);
      expect(staffOf(row.authorStaffProfileId), row.id).toBe(row.tenantId);
    }
  });

  it("cover kinds, severities, modes, statuses and the per-tenant minimum", () => {
    for (const tenantId of Object.values(TENANT)) {
      const own = BEHAVIOUR_POINTS.filter((p) => p.tenantId === tenantId);
      expect(
        kinds(own, (p) => p.kind),
        tenantId,
      ).toEqual(new Set(["positive", "negative"]));
    }
    expect(BEHAVIOUR_POINTS.some((p) => p.category === "Correction")).toBe(true);
    expect(kinds(BEHAVIOUR_INCIDENTS, (r) => r.severity)).toEqual(
      new Set(BehaviourSeveritySchema.options),
    );
    expect(BEHAVIOUR_INCIDENTS.some((r) => r.learnerIds.length > 1)).toBe(true);
    expect(kinds(COUNSELLING_SESSIONS, (r) => r.mode)).toEqual(
      new Set(CounsellingModeSchema.options),
    );
    expect(COUNSELLING_SESSIONS.some((r) => r.notes === null && r.followUpOn !== null)).toBe(true);
    expect(kinds(SAFEGUARDING_CASES, (r) => r.status)).toEqual(
      new Set(SafeguardingStatusSchema.options),
    );
    expect(SAFEGUARDING_CASES.some((r) => r.externalReferenceLast4 !== null)).toBe(true);
    for (const row of SAFEGUARDING_CASES)
      expect(["neglect", "emotional", "online", "other"], row.id).toContain(row.category);
    expect(kinds(SAFEGUARDING_CHRONOLOGY, (r) => r.kind)).toEqual(
      new Set(SafeguardingEntryKindSchema.options),
    );
    expect(kinds(RISK_SIGNALS, (r) => r.decision)).toEqual(new Set(RiskDecisionSchema.options));
  });

  it("hold risk signals for Harmony only, with reasons from attendance and behaviour only (D199, V-2)", () => {
    expect(kinds(RISK_SIGNALS, (r) => r.tenantId)).toEqual(new Set([TENANT.harmony]));
    for (const row of RISK_SIGNALS) {
      for (const reason of row.reasons) {
        expect(reason, row.id).not.toMatch(/health|clinic|medic|counsel|safeguard|allerg|injur/i);
        expect(reason, row.id).toMatch(/attendance|behaviour/i);
      }
    }
  });

  it("hold no phone numbers or email addresses in any text", () => {
    const text = JSON.stringify([
      BEHAVIOUR_POINTS,
      BEHAVIOUR_INCIDENTS,
      COUNSELLING_SESSIONS,
      SAFEGUARDING_CASES,
      SAFEGUARDING_CHRONOLOGY,
      RISK_SIGNALS,
    ]);
    expect(text).not.toMatch(/\+\d{6,}/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
  });
});
