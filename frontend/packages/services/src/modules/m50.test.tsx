import {
  APPRAISAL_IDS,
  PERSON,
  ROLE_PROFILES,
  STAFF_EMPLOYMENT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PERSIST_CACHE_KEY,
  useAppraisalAiSuggestions,
  useAppraisalCycles,
  useAppraisalReview,
  useAppraisalReviews,
  useCreateStaffGoal,
  usePdCourses,
  useSetStaffGoalStatus,
  useStaffCertifications,
  useStaffGoals,
  useStaffObservation,
  useStaffObservations,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

const rv = TENANT.riverside;
const rvIds = APPRAISAL_IDS[rv];
const rvTomProfile = ROLE_PROFILES.find(
  (p) => p.personId === PERSON.rvTom && p.kind === "staff",
)?.id;
if (!rvTomProfile) throw new Error("Missing Riverside Tom staff profile");

describe("M50 hooks", () => {
  it("loads all M50 endpoints for Riverside admin and persists only L1 reads", async () => {
    const scope = { tenantId: rv, userId: USER.rvHelen };
    signInAs({ ...ADMIN, ...scope });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        queryClient: useQueryClient(),
        cycles: useAppraisalCycles(),
        goals: useStaffGoals(),
        goalsByEmp: useStaffGoals(STAFF_EMPLOYMENT.rvTom),
        observations: useStaffObservations(rvTomProfile),
        observation: useStaffObservation(rvIds.observation),
        noObservation: useStaffObservation(null),
        reviews: useAppraisalReviews(),
        reviewsFiltered: useAppraisalReviews(rvIds.cycle, STAFF_EMPLOYMENT.rvTom),
        review: useAppraisalReview(rvIds.review),
        noReview: useAppraisalReview(null),
        pdCourses: usePdCourses(),
        certifications: useStaffCertifications(),
        certificationsByStaff: useStaffCertifications(rvTomProfile),
        aiSuggestions: useAppraisalAiSuggestions(),
        aiSuggestionsByObs: useAppraisalAiSuggestions(rvIds.observation, null),
      }),
      { wrapper: wrapper({ db }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.cycles.data?.total).toBe(1);
        expect(r.goals.data?.total).toBe(2);
        expect(r.goalsByEmp.data?.items).toHaveLength(1);
        expect(r.observations.data?.total).toBe(1);
        expect(r.observation.data?.id).toBe(rvIds.observation);
        expect(r.noObservation.fetchStatus).toBe("idle");
        expect(r.reviews.data?.total).toBe(1);
        expect(r.reviewsFiltered.data?.items).toHaveLength(1);
        expect(r.review.data?.id).toBe(rvIds.review);
        expect(r.noReview.fetchStatus).toBe("idle");
        expect(r.pdCourses.data?.total).toBe(1);
        expect(r.certifications.data?.total).toBe(1);
        expect(r.certificationsByStaff.data?.items).toHaveLength(1);
        expect(r.aiSuggestions.data?.total).toBe(1);
        expect(r.aiSuggestions.data?.items[0]?.aiGenerated).toBe(true);
        expect(r.aiSuggestionsByObs.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );

    // Wait for a cache write scheduled after every query above has settled.
    const checkpoint = ["m50-persistence-checkpoint"];
    act(() => {
      result.current.queryClient.setQueryData(checkpoint, true);
    });
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          scope,
          PERSIST_CACHE_KEY,
        );
        const keys = cached?.data.clientState.queries.map((query) => query.queryKey) ?? [];
        expect(keys).toContainEqual(checkpoint);
        const endpoints = keys
          .filter((key) => key.includes("m50"))
          .map((key) => key[key.indexOf("m50") + 1]);
        expect(new Set(endpoints)).toEqual(
          new Set(["appraisal-cycles", "staff-goals", "pd-courses", "staff-certifications"]),
        );
      },
      { timeout: 5000 },
    );
  });

  it("loads only own M50 records for a Riverside teacher", async () => {
    signInAs({ ...ADMIN, tenantId: rv, userId: USER.rvTom });
    const { result } = renderHook(
      () => ({
        cycles: useAppraisalCycles(),
        goals: useStaffGoals(),
        observations: useStaffObservations(rvTomProfile),
        observation: useStaffObservation(rvIds.observation),
        reviews: useAppraisalReviews(),
        review: useAppraisalReview(rvIds.review),
        pdCourses: usePdCourses(),
        certifications: useStaffCertifications(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.cycles.data?.items).toHaveLength(1);
        expect(r.goals.data?.items).toHaveLength(1);
        expect(r.goals.data?.items[0]?.staffEmploymentId).toBe(STAFF_EMPLOYMENT.rvTom);
        expect(r.observations.data?.items).toHaveLength(1);
        expect(r.observation.data?.id).toBe(rvIds.observation);
        expect(r.reviews.data?.items).toHaveLength(1);
        expect(r.review.data?.id).toBe(rvIds.review);
        expect(r.pdCourses.data?.items).toHaveLength(1);
        expect(r.certifications.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  });
});

describe("M50 writes", () => {
  const input = {
    staffEmploymentId: STAFF_EMPLOYMENT.rvTom,
    appraisalCycleId: rvIds.cycle,
    title: "Refine feedback prompts",
    dueOn: null,
  };

  it("refreshes filtered and unfiltered goal lists after saving", async () => {
    signInAs({ ...ADMIN, tenantId: rv, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        goals: useStaffGoals(),
        filtered: useStaffGoals(STAFF_EMPLOYMENT.rvTom),
        create: useCreateStaffGoal(),
        setStatus: useSetStaffGoalStatus(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.filtered.data?.total).toBe(1), { timeout: 5000 });
    await act(async () => {
      const goal = await result.current.create.mutateAsync(input);
      expect(goal.status).toBe("draft");
      await result.current.setStatus.mutateAsync({ goalId: goal.id, input: { status: "agreed" } });
    });
    await waitFor(
      () => {
        for (const list of [result.current.goals, result.current.filtered]) {
          expect(list.data?.items).toContainEqual(
            expect.objectContaining({ ...input, status: "agreed" }),
          );
        }
      },
      { timeout: 5000 },
    );
  });

  it("fails offline without sending a request", async () => {
    signInAs({ ...ADMIN, tenantId: rv, userId: USER.rvTom });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({ create: useCreateStaffGoal(), restoring: useIsRestoring() }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      // Let the persisted cache finish restoring so no state update lands after teardown.
      await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
      await act(async () => {
        await expect(result.current.create.mutateAsync(input)).rejects.toThrow("Connect to save");
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      online.mockRestore();
    }
  });
});
