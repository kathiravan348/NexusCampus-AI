import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { BoardingScanInput } from "@nexus/contracts";
import { useAddVehicle, useRecordBoardingScan } from "./m52-writes";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  enqueue: vi.fn(),
  flush: vi.fn(),
  db: {},
  scope: { tenantId: "tenant", userId: "user" },
}));
vi.mock("../query", () => ({
  useServices: () => ({ client: { send: mocks.send }, scope: mocks.scope, db: mocks.db }),
}));
vi.mock("@nexus/offline", () => ({
  enqueueWrite: mocks.enqueue,
  flushOutbox: mocks.flush,
}));

const scan: BoardingScanInput = {
  tripId: "trip",
  learnerId: "learner",
  stopId: "stop",
  event: "boarded",
  method: "card",
  clientId: "a7837047-0150-4c23-8610-b9ed81566dc2",
  deviceId: "device",
  at: "2026-12-18T12:00:00Z",
};
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each([false, true])(
  "queues offline with high priority and sends once when online (assigned %s)",
  async (assigned) => {
    const payload = assigned ? { ...scan, assignedDuty: true } : scan;
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    let pending: unknown;
    mocks.enqueue.mockImplementation(async (_db, _scope, entry) => {
      pending = entry;
      return { id: "entry" };
    });
    mocks.flush.mockImplementation(async (_db, _scope, transport) => {
      if (pending) {
        const entry = pending;
        pending = undefined;
        await transport(entry);
      }
    });
    mocks.send.mockResolvedValue({});
    const { result } = renderHook(() => useRecordBoardingScan(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(payload);
    });
    expect(mocks.enqueue).toHaveBeenCalledWith(
      mocks.db,
      mocks.scope,
      expect.objectContaining({
        moduleId: "M52",
        operation: "boarding.scan",
        mergeRule: "append-only",
        priority: "high",
        payload,
      }),
    );
    expect(mocks.send).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1), { timeout: 5000 });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(
      "POST",
      assigned ? "/bus-duty-scans" : "/boarding-scans",
      scan,
      expect.anything(),
      {
        headers: expect.any(Object),
      },
    );
  },
);

it("refuses online-only writes offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useAddVehicle(), { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        plate: "TEST 52",
        seats: 40,
        kind: "bus",
        trackerProvider: null,
        fitnessCertificateExpiresOn: null,
        active: true,
      }),
    ).rejects.toThrow("Connect to save");
  });
  expect(mocks.send).not.toHaveBeenCalled();
});
