import { LEARNER, mockDb, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  useAwardBehaviourPoint,
  useBehaviourIncidents,
  useBehaviourPoints,
  useEscalateBehaviourIncident,
  useSafeguardingCases,
} from "../index";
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

it("escalates a behaviour incident once with an Idempotency-Key and invalidates incidents and cases", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const incident = mockDb.behaviourIncidents.find(
    (row) => row.tenantId === TENANT.riverside && row.escalatedCaseId === null,
  )!;
  const spy = vi.spyOn(globalThis, "fetch");
  const { result } = renderHook(
    () => ({
      escalate: useEscalateBehaviourIncident(),
      incidents: useBehaviourIncidents({}),
      cases: useSafeguardingCases({}),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => expect(result.current.incidents.data && result.current.cases.data).toBeTruthy(),
    { timeout: 5000 },
  );
  const created = await act(() =>
    result.current.escalate.mutateAsync({
      incidentId: incident.id,
      input: {
        learnerId: incident.learnerIds[0]!,
        category: "other",
        level: "concern",
        externalReferenceLast4: null,
      },
    }),
  );
  const calls = spy.mock.calls.filter(([request, init]) => {
    const url = request instanceof Request ? request.url : String(request);
    const method = init?.method ?? (request instanceof Request ? request.method : "GET");
    return method === "POST" && url.endsWith(`/behaviour-incidents/${incident.id}/escalate`);
  });
  expect(calls).toHaveLength(1);
  const [req, init] = calls[0]!;
  const headers = new Headers(req instanceof Request ? req.headers : init?.headers);
  expect(headers.get("Idempotency-Key")).toBeTruthy();
  expect(created.learnerId).toBe(incident.learnerIds[0]);
  expect(created.status).toBe("open");
  await waitFor(
    () => {
      expect(
        result.current.incidents.data?.items.find((row) => row.id === incident.id)?.escalatedCaseId,
      ).toBe(created.id);
      expect(result.current.cases.data?.items.some((row) => row.id === created.id)).toBe(true);
    },
    { timeout: 5000 },
  );
});
