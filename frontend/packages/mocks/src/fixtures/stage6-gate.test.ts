import { GateLogEntrySchema, GateRestrictionSchema, VisitorPassSchema } from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { GATE, GATE_LOG, GATE_RESTRICTION, VISITOR_PASS } from "./ids-stage6-gate";
import { ROLE_PROFILES } from "./role-profiles";
import { VISITOR_PASSES } from "./visitors-gate";
import { GATE_LOG_ENTRIES, GATE_RESTRICTIONS } from "./visitors-gate-2";

const campusTenant = new Map<string, string>([
  [CAMPUS.littleSteps, TENANT.littleSteps],
  [CAMPUS.riversideNorth, TENANT.riverside],
  [CAMPUS.riversideSouth, TENANT.riverside],
  [CAMPUS.northbridge, TENANT.northbridge],
  [CAMPUS.apex, TENANT.apex],
  [CAMPUS.harmony, TENANT.harmony],
]);
const profiles = new Map(ROLE_PROFILES.map((p) => [p.id, p]));
const passes = new Map(VISITOR_PASSES.map((p) => [p.id, p]));

const unique = (ids: readonly string[]) => new Set(ids).size === ids.length;

describe("Stage 6 M60 fixtures (NEX-512)", () => {
  it("parse with the M60 contracts and use the stable ids", () => {
    for (const row of VISITOR_PASSES)
      expect(VisitorPassSchema.safeParse(row).error, row.id).toBeUndefined();
    for (const row of GATE_LOG_ENTRIES)
      expect(GateLogEntrySchema.safeParse(row).error, row.id).toBeUndefined();
    for (const row of GATE_RESTRICTIONS)
      expect(GateRestrictionSchema.safeParse(row).error, row.id).toBeUndefined();
    expect(VISITOR_PASSES.map((r) => r.id).sort()).toEqual(Object.values(VISITOR_PASS).sort());
    expect(GATE_LOG_ENTRIES.map((r) => r.id).sort()).toEqual(Object.values(GATE_LOG).sort());
    expect(GATE_RESTRICTIONS.map((r) => r.id).sort()).toEqual(
      Object.values(GATE_RESTRICTION).sort(),
    );
    expect(unique(GATE_LOG_ENTRIES.map((r) => r.clientId))).toBe(true);
  });

  it("keep every row on a campus of its own tenant and staff of that tenant", () => {
    for (const row of [...VISITOR_PASSES, ...GATE_LOG_ENTRIES]) {
      expect(campusTenant.get(row.campusId), row.id).toBe(row.tenantId);
    }
    for (const row of GATE_LOG_ENTRIES) {
      expect(Object.values(GATE)).toContain(row.gateId);
      expect(profiles.get(row.recordedByStaffProfileId)?.tenantId, row.id).toBe(row.tenantId);
      expect(row.deviceId === null, row.id).toBe(row.method === "manual");
    }
    for (const row of [...VISITOR_PASSES, ...GATE_RESTRICTIONS]) {
      expect(profiles.get(row.createdByStaffProfileId)?.tenantId, row.id).toBe(row.tenantId);
    }
  });

  it("point gate entries at passes or learners of the same tenant and corrections backwards", () => {
    for (const row of GATE_LOG_ENTRIES) {
      if (row.subjectKind === "visitor") {
        expect(passes.get(row.subjectRefId ?? "")?.tenantId, row.id).toBe(row.tenantId);
      }
      if (row.subjectKind === "learner") {
        const profile = profiles.get(row.subjectRefId ?? "");
        expect(profile?.kind, row.id).toBe("learner");
        expect(profile?.tenantId, row.id).toBe(row.tenantId);
      }
      if (row.correctsEntryId !== null) {
        const corrected = GATE_LOG_ENTRIES.find((e) => e.id === row.correctsEntryId);
        expect(corrected?.gateId, row.id).toBe(row.gateId);
        expect(Date.parse(corrected?.at ?? "") < Date.parse(row.at), row.id).toBe(true);
      }
    }
    for (const pass of VISITOR_PASSES.filter((p) => p.checkedInAt !== null)) {
      expect(
        GATE_LOG_ENTRIES.some((e) => e.subjectRefId === pass.id && e.direction === "in"),
        pass.id,
      ).toBe(true);
    }
    expect(GATE_LOG_ENTRIES.filter((e) => e.subjectKind === "vehicle")).toHaveLength(1);
    expect(GATE_LOG_ENTRIES.filter((e) => e.correctsEntryId !== null)).toHaveLength(1);
  });

  it("cover every pass status and the per-tenant minimum", () => {
    expect(new Set(VISITOR_PASSES.map((p) => p.status))).toEqual(
      new Set(["pre_registered", "checked_in", "checked_out", "cancelled", "denied"]),
    );
    for (const tenantId of Object.values(TENANT)) {
      const statuses = VISITOR_PASSES.filter((p) => p.tenantId === tenantId).map((p) => p.status);
      expect(statuses, tenantId).toContain("pre_registered");
      expect(statuses, tenantId).toContain("checked_out");
    }
    expect(VISITOR_PASSES.some((p) => p.idDocumentLast4 !== null)).toBe(true);
  });

  it("restrict learners of the same tenant only", () => {
    const learners = new Set(Object.values(LEARNER));
    for (const row of GATE_RESTRICTIONS) {
      if (row.learnerId !== null) {
        expect(learners.has(row.learnerId as never), row.id).toBe(true);
        expect(row.learnerId.split("-")[1], row.id).toBe(row.tenantId.split("-")[1]);
      }
    }
    expect(GATE_RESTRICTIONS.some((r) => r.activeTo !== null && r.activeTo < "2026-12-17")).toBe(
      true,
    );
  });
});
