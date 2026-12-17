import {
  BEHAVIOUR_INCIDENT,
  LEARNER,
  RISK_SIGNAL,
  SAFEGUARDING_CASE,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useBehaviourIncident,
  useBehaviourIncidents,
  useBehaviourPoints,
  useCounsellingSessions,
  useRiskSignals,
  useSafeguardingCase,
  useSafeguardingCases,
  useSafeguardingChronology,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M62 hooks", () => {
  it("loads behaviour, counselling and safeguarding reads", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        points: useBehaviourPoints({ kind: "negative" }),
        incidents: useBehaviourIncidents({ learnerId: LEARNER.nbNora }),
        incident: useBehaviourIncident(BEHAVIOUR_INCIDENT.nbNoraOnline),
        sessions: useCounsellingSessions(),
        cases: useSafeguardingCases({ status: "open" }),
        case: useSafeguardingCase(SAFEGUARDING_CASE.nbNoraOnline),
        chronology: useSafeguardingChronology(SAFEGUARDING_CASE.nbNoraOnline),
        signals: useRiskSignals(),
        idle: useSafeguardingChronology(null),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.points.data?.items.map((p) => p.learnerId)).toEqual([LEARNER.nbNora]);
        expect(r.incidents.data?.total).toBe(1);
        expect(r.incident.data?.severity).toBe("high");
        expect(r.sessions.data?.total).toBe(0);
        expect(r.cases.data?.items.map((c) => c.id)).toEqual([SAFEGUARDING_CASE.nbNoraOnline]);
        expect(r.case.data?.externalReferenceLast4).toBe("K7Q2");
        expect(r.chronology.data?.items.map((e) => e.kind)).toEqual([
          "concern",
          "action",
          "referral",
        ]);
        expect(r.signals.data?.total).toBe(0);
      },
      { timeout: 5000 },
    );
    expect(result.current.idle.fetchStatus).toBe("idle");
  });

  it("loads risk signals for the opted-in tenant", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.harmony, userId: USER.hmWeiLing });
    const { result } = renderHook(() => useRiskSignals({ decision: "pending" }), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(
      () =>
        expect(result.current.data?.items.map((s) => s.id)).toEqual([RISK_SIGNAL.hmRachelPending]),
      { timeout: 5000 },
    );
  });
});
