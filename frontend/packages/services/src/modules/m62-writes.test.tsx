import { LEARNER, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAwardBehaviourPoint, useBehaviourPoints } from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("queues a behaviour point offline and sends it once on reconnect", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const spy = vi.spyOn(globalThis, "fetch");
  const posts = () =>
    spy.mock.calls.filter(
      ([request, init]) =>
        (init?.method ?? (request instanceof Request ? request.method : "GET")) === "POST",
    );
  const { result } = renderHook(
    () => ({ award: useAwardBehaviourPoint(), points: useBehaviourPoints() }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(() => expect(result.current.points.data).toBeDefined(), { timeout: 5000 });
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const clientId = crypto.randomUUID();
  await act(async () => {
    expect(
      await result.current.award.mutateAsync({
        learnerId: LEARNER.rvLeo,
        category: "Helping",
        kind: "positive",
        points: 5,
        awardedAt: "2026-10-01T00:00:00Z",
        clientId,
        deviceId: null,
        note: null,
      }),
    ).toMatchObject({ queued: true });
  });
  expect(posts()).toHaveLength(0);
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  await waitFor(
    () =>
      expect(
        result.current.points.data?.items.filter((row) => row.clientId === clientId),
      ).toHaveLength(1),
    { timeout: 5000 },
  );
  expect(posts()).toHaveLength(1);
});
