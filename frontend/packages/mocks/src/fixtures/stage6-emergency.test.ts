import {
  CrisisLogEntrySchema,
  EmergencyAiDecisionSchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  MusterEntrySchema,
  ReunificationSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { EMERGENCY_AI_DRAFTS, EMERGENCY_BROADCASTS, EMERGENCY_EVENTS } from "./emergency";
import { CRISIS_LOG_ENTRIES, MUSTER_ENTRIES, REUNIFICATIONS } from "./emergency-2";
import { AUTHORISED_PICKUPS } from "./families";
import { TENANT } from "./ids";
import * as IDS from "./ids-stage6-emergency";
import { LEARNERS } from "./learner-records";
import { PEOPLE } from "./people";
import { GUARDIAN_LINKS, ROLE_PROFILES } from "./role-profiles";
import { VISITOR_PASSES } from "./visitors-gate";

type Parser = { safeParse(value: unknown): { error?: unknown } };

const events = new Map(EMERGENCY_EVENTS.map((e) => [e.id, e]));
const drafts = new Map(EMERGENCY_AI_DRAFTS.map((d) => [d.id, d]));
const profiles = new Map(ROLE_PROFILES.map((p) => [p.id, p]));
const sorted = (ids: readonly string[]) => [...ids].sort();

describe("Stage 6 M85 fixtures (NEX-513)", () => {
  it("parse with the M85 contracts and use the stable ids", () => {
    const sets: [Parser, readonly { id: string }[], Record<string, string>][] = [
      [EmergencyEventSchema, EMERGENCY_EVENTS, IDS.EMERGENCY_EVENT],
      [EmergencyBroadcastSchema, EMERGENCY_BROADCASTS, IDS.EMERGENCY_BROADCAST],
      [EmergencyAiDraftSchema, EMERGENCY_AI_DRAFTS, IDS.EMERGENCY_AI_DRAFT],
      [MusterEntrySchema, MUSTER_ENTRIES, IDS.MUSTER_ENTRY],
      [ReunificationSchema, REUNIFICATIONS, IDS.REUNIFICATION],
      [CrisisLogEntrySchema, CRISIS_LOG_ENTRIES, IDS.CRISIS_LOG],
    ];
    for (const [schema, rows, ids] of sets) {
      for (const row of rows) expect(schema.safeParse(row).error, row.id).toBeUndefined();
      expect(sorted(rows.map((r) => r.id))).toEqual(sorted(Object.values(ids)));
    }
    const clientIds = [...MUSTER_ENTRIES, ...REUNIFICATIONS].map((r) => r.clientId);
    expect(new Set(clientIds).size).toBe(clientIds.length);
  });

  it("keep child rows on their event's tenant and not before the event start", () => {
    const rows = [
      ...EMERGENCY_BROADCASTS.map((r) => ({ ...r, time: r.sentAt })),
      ...MUSTER_ENTRIES.map((r) => ({ ...r, time: r.at })),
      ...REUNIFICATIONS.map((r) => ({ ...r, time: r.releasedAt })),
      ...CRISIS_LOG_ENTRIES.map((r) => ({ ...r, time: r.at })),
    ];
    for (const row of rows) {
      const event = events.get(row.eventId);
      expect(event?.tenantId, row.id).toBe(row.tenantId);
      expect(Date.parse(row.time) >= Date.parse(event?.startedAt ?? ""), row.id).toBe(true);
    }
    for (const row of EMERGENCY_EVENTS) {
      expect(profiles.get(row.startedByStaffProfileId)?.tenantId, row.id).toBe(row.tenantId);
    }
  });

  it("point muster marks at people of the same tenant, latest mark wins", () => {
    for (const row of MUSTER_ENTRIES) {
      if (row.personKind === "visitor") {
        const pass = VISITOR_PASSES.find((p) => p.id === row.personRefId);
        expect(pass?.tenantId, row.id).toBe(row.tenantId);
        expect(pass?.status, row.id).toBe("checked_in");
      } else {
        const profile = profiles.get(row.personRefId);
        expect(profile?.kind, row.id).toBe(row.personKind);
        expect(profile?.tenantId, row.id).toBe(row.tenantId);
      }
      expect(profiles.get(row.recordedByStaffProfileId)?.tenantId, row.id).toBe(row.tenantId);
    }
    const missing = MUSTER_ENTRIES.find((r) => r.status === "missing");
    const later = MUSTER_ENTRIES.filter(
      (r) => r.personRefId === missing?.personRefId && r.eventId === missing?.eventId,
    ).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    expect(later?.status).toBe("safe");
    expect(MUSTER_ENTRIES.some((r) => r.status === "injured")).toBe(true);
    expect(MUSTER_ENTRIES.some((r) => r.deviceId === null)).toBe(true);
    for (const event of EMERGENCY_EVENTS.filter((e) => e.status === "ended")) {
      const kinds = MUSTER_ENTRIES.filter((r) => r.eventId === event.id).map((r) => r.personKind);
      expect(kinds, event.id).toContain("learner");
      expect(kinds, event.id).toContain("staff");
    }
  });

  it("release each learner to a collector linked to that learner", () => {
    for (const row of REUNIFICATIONS) {
      const learner = LEARNERS.find((l) => l.id === row.learnerId && l.tenantId === row.tenantId);
      expect(learner, row.id).toBeDefined();
      if (row.collectorKind === "guardian") {
        const link = GUARDIAN_LINKS.find(
          (g) =>
            g.guardianPersonId === row.collectorRefId && g.learnerPersonId === learner?.personId,
        );
        expect(link?.tenantId, row.id).toBe(row.tenantId);
      }
      if (row.collectorKind === "authorised_person") {
        const pickup = AUTHORISED_PICKUPS.find((p) => p.id === row.collectorRefId);
        expect(pickup?.learnerPersonId, row.id).toBe(learner?.personId);
      }
      expect(profiles.get(row.recordedByStaffProfileId)?.kind, row.id).toBe("staff");
    }
    expect(new Set(REUNIFICATIONS.map((r) => r.collectorKind)).size).toBeGreaterThanOrEqual(3);
  });

  it("send only accepted or edited drafts and cover every drill and decision", () => {
    for (const row of EMERGENCY_BROADCASTS) {
      expect(row.delivered + row.failed <= row.queued, row.id).toBe(true);
      if (row.aiDraftId !== null) {
        const draft = drafts.get(row.aiDraftId);
        expect(draft?.tenantId, row.id).toBe(row.tenantId);
        expect(["accepted", "edited"], row.id).toContain(draft?.decision);
        expect(Date.parse(draft?.decidedAt ?? "") <= Date.parse(row.sentAt), row.id).toBe(true);
      }
    }
    for (const event of EMERGENCY_EVENTS.filter((e) => e.status === "ended")) {
      expect(
        EMERGENCY_BROADCASTS.some((b) => b.eventId === event.id),
        event.id,
      ).toBe(true);
    }
    for (const tenantId of Object.values(TENANT)) {
      const drill = EMERGENCY_EVENTS.find((e) => e.tenantId === tenantId && e.mode === "drill");
      expect(drill, tenantId).toBeDefined();
    }
    expect(EMERGENCY_EVENTS.filter((e) => e.mode === "real")).toHaveLength(1);
    expect(new Set(EMERGENCY_EVENTS.map((e) => e.status))).toEqual(
      new Set(["active", "ended", "cancelled"]),
    );
    expect(new Set(EMERGENCY_AI_DRAFTS.map((d) => d.decision))).toEqual(
      new Set(EmergencyAiDecisionSchema.options),
    );
    expect(
      EMERGENCY_AI_DRAFTS.some((d) => d.kind === "drill_checklist" && d.eventId === null),
    ).toBe(true);
  });

  it("keep learner names and health details out of the crisis log", () => {
    const learnerPeople = new Set(LEARNERS.map((l) => l.personId));
    const names = PEOPLE.filter((p) => learnerPeople.has(p.id)).flatMap((p) =>
      p.legalName.split(" "),
    );
    for (const row of CRISIS_LOG_ENTRIES) {
      for (const name of names) expect(row.text, row.id).not.toContain(name);
      expect(row.text, row.id).not.toMatch(/injur|medic|health/i);
    }
    expect(CRISIS_LOG_ENTRIES.length).toBeGreaterThanOrEqual(3);
  });
});
