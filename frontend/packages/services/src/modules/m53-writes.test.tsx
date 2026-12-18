import { mockDb, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStartRollCall, useRecordRollCallMark, useRollCalls } from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("queues roll calls and marks offline and sends each once", async () => {
  const tenantId = TENANT.riverside;
  signInAs({ ...ADMIN, tenantId, userId: USER.rvHelen });
  mockDb.entitlements.push({
    tenantId,
    moduleId: "M53",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
  const allocation = mockDb.bedAllocations.find(
    (a) => a.tenantId === tenantId && a.status === "active",
  )!;
  const room = mockDb.hostelRooms.find((r) => r.id === allocation.roomId)!;
  const spy = vi.spyOn(globalThis, "fetch");
  const posts = () =>
    spy.mock.calls.filter(
      ([request, init]) =>
        (init?.method ?? (request instanceof Request ? request.method : "GET")) === "POST",
    );
  const { result } = renderHook(
    () => ({
      start: useStartRollCall(),
      mark: useRecordRollCallMark(),
      calls: useRollCalls(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(() => expect(result.current.calls.data).toBeDefined(), { timeout: 5000 });
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const clientId = crypto.randomUUID();
  const markId = crypto.randomUUID();
  const at = new Date().toISOString();
  await act(async () => {
    expect(
      await result.current.start.mutateAsync({
        blockId: room.blockId,
        kind: "night",
        takenAt: at,
        clientId,
        deviceId: "dev-test",
      }),
    ).toMatchObject({ queued: true });
    expect(
      await result.current.mark.mutateAsync({
        rollCallId: clientId,
        learnerId: allocation.learnerId,
        status: "present",
        at,
        clientId: markId,
        deviceId: "dev-test",
      }),
    ).toMatchObject({ queued: true });
  });
  expect(posts()).toHaveLength(0);
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  await waitFor(
    () => expect(mockDb.rollCallMarks.filter((m) => m.clientId === markId)).toHaveLength(1),
    { timeout: 5000 },
  );
  expect(mockDb.rollCalls.filter((r) => r.clientId === clientId)).toHaveLength(1);
  expect(posts()).toHaveLength(2);
});
