import {
  DEGREE_AUDIT,
  ELECTIVE_REGISTRATION,
  LEARNER,
  PATH_ADVICE_ID,
  ROLE_ASSIGNMENTS,
  REGISTRATION_WINDOW,
  TENANT,
  THESIS,
  USER,
  resetMockDb,
  roleId,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useDecideRegistration,
  useReviewPathAdvice,
  useDegreeAudits,
  useElectiveRegistrations,
  usePathAdvice,
  useProgramRequirements,
  useRegistrationWindows,
  useTheses,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M42 hooks", () => {
  it("loads requirements, windows, registrations, audits, theses and advice", async () => {
    const tenantId = TENANT.northbridge;
    const admin = ROLE_ASSIGNMENTS.find(
      (row) => row.roleId === roleId(tenantId, "admin") || row.roleId === roleId(tenantId, "owner"),
    )!.userId;
    signInAs({ ...ADMIN, tenantId, userId: admin });
    const { result } = renderHook(
      () => ({
        requirements: useProgramRequirements(),
        windows: useRegistrationWindows(),
        registrations: useElectiveRegistrations(LEARNER.nbJordan, REGISTRATION_WINDOW.nbSpringOpen),
        audits: useDegreeAudits(LEARNER.nbAiden),
        theses: useTheses(LEARNER.nbJordan),
        advice: usePathAdvice(LEARNER.nbAiden),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { requirements, windows, registrations, audits, theses, advice } = result.current;
      expect(requirements.data?.total).toBe(3);
      expect(windows.data?.total).toBe(3);
      expect(registrations.data?.items.map((row) => row.id)).toEqual([
        ELECTIVE_REGISTRATION.nbWithdrawn,
      ]);
      expect(audits.data?.items.map((row) => row.id)).toEqual([DEGREE_AUDIT.nbAidenProgress]);
      expect(theses.data?.items.map((row) => row.id)).toEqual([THESIS.nbSubmitted]);
      expect(advice.data?.items.map((row) => row.id)).toEqual([PATH_ADVICE_ID.nbReviewed]);
    });
  });
});

describe("M42 registrar write hooks (NEX-292)", () => {
  it("keys each write and refreshes registrations and advice", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          registrations: useElectiveRegistrations(LEARNER.nbAiden),
          advice: usePathAdvice(),
          decide: useDecideRegistration(),
          review: useReviewPathAdvice(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => {
        expect(result.current.registrations.isSuccess).toBe(true);
        expect(result.current.advice.isSuccess).toBe(true);
      });
      const keys = new Set<string>();

      async function verifyWrite(path: string, mutate: () => Promise<unknown>) {
        fetchSpy.mockClear();
        await act(async () => {
          await mutate();
        });
        const requests = fetchSpy.mock.calls.map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
        );
        const write = requests.find(
          (request) => request.method === "POST" && new URL(request.url).pathname.endsWith(path),
        );
        const key = write?.headers.get("Idempotency-Key");
        expect(key).toBeTruthy();
        if (key) keys.add(key);
        const reads = requests
          .filter((request) => request.method === "GET")
          .map((request) => new URL(request.url).pathname);
        expect(reads).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/\/elective-registrations$/),
            expect.stringMatching(/\/path-advice$/),
          ]),
        );
      }

      const registrationId = ELECTIVE_REGISTRATION.nbSubmitted;
      await verifyWrite(`/elective-registrations/${registrationId}/decision`, () =>
        result.current.decide.mutateAsync({ registrationId, input: { status: "waitlisted" } }),
      );
      await verifyWrite(`/elective-registrations/${registrationId}/decision`, () =>
        result.current.decide.mutateAsync({ registrationId, input: { status: "confirmed" } }),
      );
      await waitFor(() =>
        expect(result.current.registrations.data?.items[0]?.status).toBe("confirmed"),
      );
      await verifyWrite(`/path-advice/${PATH_ADVICE_ID.nbDraft}/review`, () =>
        result.current.review.mutateAsync({ adviceId: PATH_ADVICE_ID.nbDraft }),
      );
      await waitFor(() =>
        expect(result.current.advice.data?.items.every((row) => row.status === "reviewed")).toBe(
          true,
        ),
      );
      expect(keys.size).toBe(3);

      // Reviewed advice: the hook surfaces the 409.
      await act(async () => {
        await expect(
          result.current.review.mutateAsync({ adviceId: PATH_ADVICE_ID.nbReviewed }),
        ).rejects.toThrow();
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
