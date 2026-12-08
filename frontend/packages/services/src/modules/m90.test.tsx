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
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAcknowledgePolicy,
  useApproveGovernanceMinutes,
  useApprovePolicyVersion,
  useCancelGovernanceMeeting,
  useDecideGovernanceAiSummary,
  useGovernanceBodies,
  useGovernanceMeeting,
  useGovernanceMeetings,
  useGovernanceMinutes,
  useGovernanceMinutesAiSummaries,
  useGovernanceMinutesRecord,
  useGovernanceResolutions,
  useHoldGovernanceMeeting,
  usePolicies,
  usePolicy,
  usePolicyAcknowledgements,
  usePolicyVersions,
  useRecordGovernanceResolution,
  useScheduleGovernanceMeeting,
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

const T = { timeout: 5000 };

describe("M90 write hooks", () => {
  it("rejects every manage hook offline without queuing or posting", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    const { result, unmount } = renderHook(
      () => ({
        meetings: useGovernanceMeetings(),
        schedule: useScheduleGovernanceMeeting(),
        hold: useHoldGovernanceMeeting(),
        cancel: useCancelGovernanceMeeting(),
        resolution: useRecordGovernanceResolution(),
        approveMinutes: useApproveGovernanceMinutes(),
        decideAi: useDecideGovernanceAiSummary(),
        approvePolicy: useApprovePolicyVersion(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.meetings.data?.total).toBe(2), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      reachable.mockReturnValue(false);
      await act(async () => {
        await expect(
          result.current.schedule.mutateAsync({
            clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            bodyId: GOVERNANCE_BODY.rvBoard,
            title: "Offline Board Meeting",
            startsAt: "2026-10-01T09:00:00Z",
            endsAt: "2026-10-01T10:00:00Z",
            location: null,
            agenda: [
              { order: 1, title: "Item 1", presenterStaffProfileId: null, paperFileIds: [] },
            ],
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.hold.mutateAsync({ meetingId: GOVERNANCE_MEETING.rvSubScheduled }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.cancel.mutateAsync({
            meetingId: GOVERNANCE_MEETING.rvSubScheduled,
            input: { cancelReason: "Offline cancel" },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.resolution.mutateAsync({
            clientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            meetingId: GOVERNANCE_MEETING.rvAutumnHeld,
            agendaOrder: 1,
            number: "RV-GB-2026/99",
            text: "Offline resolution",
            votesFor: 2,
            votesAgainst: 0,
            abstentions: 0,
            outcome: "passed",
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.approveMinutes.mutateAsync({
            minutesId: GOVERNANCE_MINUTES_ID.rvAutumnV2,
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.decideAi.mutateAsync({
            summaryId: GOVERNANCE_MINUTES_AI_SUMMARY.rvAutumn,
            input: { decision: "accepted", editedSummary: null },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.approvePolicy.mutateAsync({
            versionId: POLICY_VERSION.rvFinV1,
            input: { effectiveFrom: "2026-12-20", nextReviewOn: null, approvingBodyId: null },
          }),
        ).rejects.toThrow("Connect to save");
      });
      await waitFor(() => expect(result.current.approvePolicy.isError).toBe(true), T);
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(0);
      unmount();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });

  it("runs online governance and policy-manage writes and refreshes lists and details", async () => {
    const pendingAi = {
      ...mockDb.governanceMinutesAiSummaries.find(
        (s) => s.id === GOVERNANCE_MINUTES_AI_SUMMARY.rvAutumn,
      )!,
      id: "gmas-rv-svc-pending",
      minutesId: GOVERNANCE_MINUTES_ID.rvAutumnV2,
      decision: "pending" as const,
      decidedByStaffProfileId: null,
      decidedAt: null,
    };
    mockDb.governanceMinutesAiSummaries.push(pendingAi);

    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    let meetingId: string | null = null;
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => ({
        meetings: useGovernanceMeetings(),
        meeting: useGovernanceMeeting(id),
        subMeeting: useGovernanceMeeting(GOVERNANCE_MEETING.rvSubScheduled),
        resolutions: useGovernanceResolutions(id),
        minutes: useGovernanceMinutes(GOVERNANCE_MEETING.rvAutumnHeld),
        minutesDetail: useGovernanceMinutesRecord(GOVERNANCE_MINUTES_ID.rvAutumnV2),
        summaries: useGovernanceMinutesAiSummaries(GOVERNANCE_MINUTES_ID.rvAutumnV2),
        versions: usePolicyVersions(POLICY.rvFinance),
        schedule: useScheduleGovernanceMeeting(),
        hold: useHoldGovernanceMeeting(),
        cancel: useCancelGovernanceMeeting(),
        recordResolution: useRecordGovernanceResolution(),
        approveMinutes: useApproveGovernanceMinutes(),
        decideAi: useDecideGovernanceAiSummary(),
        approvePolicy: useApprovePolicyVersion(),
      }),
      { initialProps: { id: meetingId }, wrapper: wrapper({ db }) },
    );
    await waitFor(() => {
      expect(result.current.meetings.data?.total).toBe(2);
      expect(result.current.minutesDetail.data?.status).toBe("draft");
      expect(result.current.versions.data?.items[0]?.status).toBe("draft");
    }, T);

    await act(async () => {
      const scheduled = await result.current.schedule.mutateAsync({
        clientId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        bodyId: GOVERNANCE_BODY.rvBoard,
        title: "Autumn Follow-up Board Meeting",
        startsAt: "2026-10-05T09:00:00Z",
        endsAt: "2026-10-05T10:30:00Z",
        location: "Council Room",
        agenda: [
          {
            order: 1,
            title: "Capital reserve vote",
            presenterStaffProfileId: null,
            paperFileIds: [],
          },
        ],
      });
      meetingId = scheduled.id;
    });
    rerender({ id: meetingId });
    await waitFor(() => {
      expect(result.current.meetings.data?.total).toBe(3);
      expect(result.current.meeting.data?.status).toBe("scheduled");
    }, T);

    await act(async () => {
      await result.current.hold.mutateAsync({ meetingId: meetingId! });
      await result.current.cancel.mutateAsync({
        meetingId: GOVERNANCE_MEETING.rvSubScheduled,
        input: { cancelReason: "Deferred to next term." },
      });
    });
    await waitFor(() => {
      expect(result.current.meeting.data?.status).toBe("held");
      expect(result.current.subMeeting.data?.status).toBe("cancelled");
    }, T);

    await act(async () => {
      await result.current.recordResolution.mutateAsync({
        clientId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        meetingId: meetingId!,
        agendaOrder: 1,
        number: "RV-GB-2026/03",
        text: "Approve the revised capital reserve allocation.",
        votesFor: 3,
        votesAgainst: 0,
        abstentions: 0,
        outcome: "passed",
      });
      await result.current.approveMinutes.mutateAsync({
        minutesId: GOVERNANCE_MINUTES_ID.rvAutumnV2,
      });
      await result.current.decideAi.mutateAsync({
        summaryId: pendingAi.id,
        input: { decision: "edited", editedSummary: "Edited governance minutes summary." },
      });
      await result.current.approvePolicy.mutateAsync({
        versionId: POLICY_VERSION.rvFinV1,
        input: {
          effectiveFrom: "2026-12-20",
          nextReviewOn: "2027-06-20",
          approvingBodyId: GOVERNANCE_BODY.rvBoard,
        },
      });
    });

    await waitFor(() => {
      expect(result.current.resolutions.data?.items).toHaveLength(1);
      expect(result.current.minutesDetail.data?.status).toBe("approved");
      expect(result.current.minutes.data?.items.every((m) => m.status === "approved")).toBe(true);
      expect(result.current.summaries.data?.items[0]?.decision).toBe("edited");
      expect(result.current.summaries.data?.items[0]?.summary).toBe(
        "Edited governance minutes summary.",
      );
      expect(result.current.versions.data?.items[0]?.status).toBe("approved");
    }, T);
    expect(await db.outbox.count()).toBe(0);
  });

  it("acknowledges online and queues/replays once via L2 outbox offline", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    const { result, unmount } = renderHook(
      () => ({
        acks: usePolicyAcknowledgements(POLICY_VERSION.rvSafeV2),
        acknowledge: useAcknowledgePolicy(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.acks.data?.total).toBe(2), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    const offlineClientId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    try {
      // Offline: queued in outbox, 0 POSTs sent
      reachable.mockReturnValue(false);
      await act(async () => {
        expect(
          await result.current.acknowledge.mutateAsync({
            clientId: offlineClientId,
            policyVersionId: POLICY_VERSION.rvSafeV2,
          }),
        ).toMatchObject({ queued: true });
      });
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(1);

      // Reconnect: flushed once, list refreshes, outbox empties
      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(result.current.acks.data?.total).toBe(3), T);
      await waitFor(async () => expect(await db.outbox.count()).toBe(0), T);
      expect(posts()).toHaveLength(1);

      // Online replay with the same clientId succeeds (200) without adding a duplicate
      await act(async () => {
        const replay = await result.current.acknowledge.mutateAsync({
          clientId: offlineClientId,
          policyVersionId: POLICY_VERSION.rvSafeV2,
        });
        expect(replay.queued).toBe(false);
      });
      await waitFor(() => expect(result.current.acks.data?.total).toBe(3), T);
      unmount();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });
});
