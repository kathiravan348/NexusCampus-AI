import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useRecordGoalProgress,
  useRecordSupportSession,
  useSupportPlan,
  useSupportPlanAccommodations,
  useSupportPlanGoals,
  useSupportPlanProgress,
  useSupportPlans,
  useSupportPlanSessions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M38 hooks", () => {
  it("loads support plans, goals, accommodations, sessions and goal progress", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const plans = useSupportPlans();
        const firstPlan = plans.data?.items[0];
        const planId = firstPlan?.id ?? null;
        const learnerId = firstPlan?.learnerId ?? null;
        return {
          plans,
          plansByLearner: useSupportPlans(learnerId),
          plan: useSupportPlan(planId),
          goals: useSupportPlanGoals(planId),
          accommodations: useSupportPlanAccommodations(planId),
          sessions: useSupportPlanSessions(planId),
          progress: useSupportPlanProgress(planId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { plans, plansByLearner, plan, goals, accommodations, sessions, progress } =
        result.current;
      expect(plans.data?.total).toBe(2);
      expect(plansByLearner.data?.items).toHaveLength(1);
      expect(plan.data?.kind).toBe("iep");
      expect(goals.data?.total).toBe(1);
      expect(accommodations.data?.total).toBe(1);
      expect(sessions.data?.total).toBe(1);
      expect(progress.data?.total).toBe(3);
    });
  });

  it("sends distinct idempotency keys and refreshes the matching plan lists", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(
      () => {
        const plans = useSupportPlans();
        const plan = plans.data?.items.find((item) => item.status === "active");
        const planId = plan?.id ?? "";
        return {
          plan,
          goals: useSupportPlanGoals(plan?.id ?? null),
          sessions: useSupportPlanSessions(plan?.id ?? null),
          progress: useSupportPlanProgress(plan?.id ?? null),
          recordSession: useRecordSupportSession(planId),
          recordProgress: useRecordGoalProgress(planId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      expect(result.current.goals.isSuccess).toBe(true);
      expect(result.current.sessions.isSuccess).toBe(true);
      expect(result.current.progress.isSuccess).toBe(true);
    });
    const { plan, goals, sessions, progress } = result.current;
    const goal = goals.data!.items.find((item) => item.status === "active")!;
    const date = plan!.startOn;
    const sessionTotal = sessions.data!.total;
    const progressTotal = progress.data!.total;

    await act(async () => {
      await result.current.recordSession.mutateAsync({
        input: { goalId: goal.id, date, minutes: 25, note: null },
      });
    });
    await waitFor(() => {
      expect(result.current.sessions.data?.total).toBe(sessionTotal + 1);
    });
    expect(result.current.progress.data?.total).toBe(progressTotal);

    await act(async () => {
      await result.current.recordProgress.mutateAsync({
        goalId: goal.id,
        input: { recordedOn: date, rating: "progressing", note: null },
      });
    });
    await waitFor(() => {
      expect(result.current.progress.data?.total).toBe(progressTotal + 1);
    });
    expect(result.current.sessions.data?.total).toBe(sessionTotal + 1);

    const writeKeys = fetchSpy.mock.calls.flatMap(([request, init]) => {
      const source = request instanceof Request ? request : undefined;
      if ((init?.method ?? source?.method) !== "POST") return [];
      return [new Headers(init?.headers ?? source?.headers).get("Idempotency-Key")];
    });
    expect(writeKeys).toEqual([expect.stringMatching(/\S/), expect.stringMatching(/\S/)]);
    expect(new Set(writeKeys).size).toBe(2);
  });
});
