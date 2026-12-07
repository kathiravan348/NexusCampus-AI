import {
  GOVERNANCE_BODY,
  GOVERNANCE_MEETING,
  GOVERNANCE_MINUTES_AI_SUMMARY,
  GOVERNANCE_MINUTES_ID,
  GOVERNANCE_RESOLUTION,
  POLICY,
  POLICY_ACKNOWLEDGEMENT,
  POLICY_VERSION,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useGovernanceBodies,
  useGovernanceMeeting,
  useGovernanceMeetings,
  useGovernanceMinutes,
  useGovernanceMinutesAiSummaries,
  useGovernanceMinutesRecord,
  useGovernanceResolutions,
  usePolicies,
  usePolicy,
  usePolicyAcknowledgements,
  usePolicyVersions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M90 hooks", () => {
  it("loads all M90 governance and policy hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        bodies: useGovernanceBodies(),
        meetings: useGovernanceMeetings(),
        boardMeetings: useGovernanceMeetings(GOVERNANCE_BODY.rvBoard),
        meeting: useGovernanceMeeting(GOVERNANCE_MEETING.rvAutumnHeld),
        noMeeting: useGovernanceMeeting(null),
        resolutions: useGovernanceResolutions(),
        autumnResolutions: useGovernanceResolutions(GOVERNANCE_MEETING.rvAutumnHeld),
        minutes: useGovernanceMinutes(),
        autumnMinutes: useGovernanceMinutes(GOVERNANCE_MEETING.rvAutumnHeld),
        minutesRecord: useGovernanceMinutesRecord(GOVERNANCE_MINUTES_ID.rvAutumnV1),
        noMinutesRecord: useGovernanceMinutesRecord(null),
        summaries: useGovernanceMinutesAiSummaries(),
        autumnSummaries: useGovernanceMinutesAiSummaries(GOVERNANCE_MINUTES_ID.rvAutumnV1),
        policies: usePolicies(),
        policy: usePolicy(POLICY.rvSafeguarding),
        noPolicy: usePolicy(null),
        versions: usePolicyVersions(),
        safeVersions: usePolicyVersions(POLICY.rvSafeguarding),
        acks: usePolicyAcknowledgements(),
        safeV2Acks: usePolicyAcknowledgements(POLICY_VERSION.rvSafeV2),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.bodies.data?.total).toBe(2);
        expect(r.meetings.data?.total).toBe(2);
        expect(r.boardMeetings.data?.items.map((item) => item.id)).toEqual([
          GOVERNANCE_MEETING.rvAutumnHeld,
        ]);
        expect(r.meeting.data?.id).toBe(GOVERNANCE_MEETING.rvAutumnHeld);
        expect(r.noMeeting.fetchStatus).toBe("idle");
        expect(r.resolutions.data?.total).toBe(2);
        expect(r.autumnResolutions.data?.items.map((item) => item.id)).toEqual([
          GOVERNANCE_RESOLUTION.rvPolicy,
          GOVERNANCE_RESOLUTION.rvReserve,
        ]);
        expect(r.minutes.data?.total).toBe(2);
        expect(r.autumnMinutes.data?.items.map((item) => item.id)).toEqual([
          GOVERNANCE_MINUTES_ID.rvAutumnV1,
          GOVERNANCE_MINUTES_ID.rvAutumnV2,
        ]);
        expect(r.minutesRecord.data?.id).toBe(GOVERNANCE_MINUTES_ID.rvAutumnV1);
        expect(r.noMinutesRecord.fetchStatus).toBe("idle");
        expect(r.summaries.data?.total).toBe(1);
        expect(r.autumnSummaries.data?.items.map((item) => item.id)).toEqual([
          GOVERNANCE_MINUTES_AI_SUMMARY.rvAutumn,
        ]);
        expect(r.policies.data?.total).toBe(2);
        expect(r.policy.data?.id).toBe(POLICY.rvSafeguarding);
        expect(r.noPolicy.fetchStatus).toBe("idle");
        expect(r.versions.data?.total).toBe(3);
        expect(r.safeVersions.data?.items.map((item) => item.id)).toEqual([
          POLICY_VERSION.rvSafeV1,
          POLICY_VERSION.rvSafeV2,
        ]);
        expect(r.acks.data?.total).toBe(2);
        expect(r.safeV2Acks.data?.items.map((item) => item.id)).toEqual([
          POLICY_ACKNOWLEDGEMENT.rvStaffTom,
          POLICY_ACKNOWLEDGEMENT.rvGuardianGrace,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads scoped governance and policy data for teacher, guardian and learner", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const teacher = renderHook(
      () => ({
        minutes: useGovernanceMinutes(),
        versions: usePolicyVersions(),
        acks: usePolicyAcknowledgements(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(teacher.result.current.minutes.data?.items.map((item) => item.id)).toEqual([
          GOVERNANCE_MINUTES_ID.rvAutumnV1,
        ]);
        expect(teacher.result.current.versions.data?.items.map((item) => item.id)).toEqual([
          POLICY_VERSION.rvSafeV1,
          POLICY_VERSION.rvSafeV2,
        ]);
        expect(teacher.result.current.acks.data?.items.map((item) => item.id)).toEqual([
          POLICY_ACKNOWLEDGEMENT.rvStaffTom,
        ]);
      },
      { timeout: 5000 },
    );

    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvGrace });
    const guardian = renderHook(
      () => ({
        policies: usePolicies(),
        acks: usePolicyAcknowledgements(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(guardian.result.current.policies.data?.total).toBe(2);
        expect(guardian.result.current.acks.data?.items.map((item) => item.id)).toEqual([
          POLICY_ACKNOWLEDGEMENT.rvGuardianGrace,
        ]);
      },
      { timeout: 5000 },
    );

    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbJordan });
    const learner = renderHook(
      () => ({
        versions: usePolicyVersions(),
        acks: usePolicyAcknowledgements(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(learner.result.current.versions.data?.items.map((item) => item.id)).toEqual([
          POLICY_VERSION.nbAcadV1,
          POLICY_VERSION.nbHrV1,
        ]);
        expect(learner.result.current.acks.data?.items.map((item) => item.id)).toEqual([
          POLICY_ACKNOWLEDGEMENT.nbLearnerJordan,
        ]);
      },
      { timeout: 5000 },
    );
  });
});
