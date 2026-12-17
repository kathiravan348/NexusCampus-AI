import { GATE, GATE_RESTRICTION, TENANT, USER, VISITOR_PASS, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useGateLog,
  useGateLogEntry,
  useGateRestriction,
  useGateRestrictions,
  useVisitorPass,
  useVisitorPasses,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M60 hooks", () => {
  it("loads visitor passes, the gate log and gate restrictions with filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => {
        const passes = useVisitorPasses();
        const gate = useGateLog();
        const firstEntryId = gate.data?.items[0]?.id ?? null;
        return {
          passes,
          inside: useVisitorPasses({ status: "checked_in" }),
          pass: useVisitorPass(VISITOR_PASS.nbOfficialInside),
          gate,
          byGate: useGateLog({ gateId: GATE.northbridge, subjectKind: "visitor" }),
          entry: useGateLogEntry(firstEntryId),
          restrictions: useGateRestrictions(),
          active: useGateRestrictions({ active: true }),
          restriction: useGateRestriction(GATE_RESTRICTION.nbDenyEntry),
          idle: useVisitorPass(null),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.passes.data?.items.length).toBeGreaterThan(1);
        expect(r.inside.data?.items.map((p) => p.id)).toEqual([VISITOR_PASS.nbOfficialInside]);
        expect(r.pass.data?.status).toBe("checked_in");
        expect(r.gate.data?.items.length).toBeGreaterThan(0);
        expect(r.byGate.data?.items.every((e) => e.subjectKind === "visitor")).toBe(true);
        expect(r.entry.data?.id).toBe(r.gate.data?.items[0]?.id);
        expect(r.restrictions.data?.total).toBe(2);
        expect(r.active.data?.items.map((x) => x.id)).toEqual([GATE_RESTRICTION.nbDenyEntry]);
        expect(r.restriction.data?.kind).toBe("deny_entry");
      },
      { timeout: 5000 },
    );
    expect(result.current.idle.fetchStatus).toBe("idle");
  });
});
