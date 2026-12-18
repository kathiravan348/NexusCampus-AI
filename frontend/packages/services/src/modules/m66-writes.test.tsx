import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useRecordTripRollCall } from "./m66-writes";

const { send, enqueue, flush } = vi.hoisted(() => ({
  send: vi.fn(),
  enqueue: vi.fn(),
  flush: vi.fn(),
}));
vi.mock("../query", () => {
  const services = { client: { send }, scope: { tenantId: "tenant", userId: "user" }, db: {} };
  return { useServices: () => services };
});
vi.mock("@nexus/offline", () => ({
  enqueueWrite: enqueue,
  flushOutbox: flush,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("queues a roll call offline and sends it on reconnect", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const body = {
    tripId: "trip",
    point: "Boarding",
    takenAt: "2026-12-18T08:00:00Z",
    marks: [{ learnerId: "learner", status: "present" as const }],
    clientId: crypto.randomUUID(),
    deviceId: "device",
  };
  const entry = {
    id: "entry",
    moduleId: "M66",
    operation: "rollcall.record",
    payload: body,
    idempotencyKey: "key",
  };
  enqueue.mockResolvedValue(entry);
  send.mockResolvedValue(body);
  flush.mockImplementation(async (_db, _scope, transport) => {
    await transport(entry);
  });
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useRecordTripRollCall(), { wrapper });
  await act(async () => {
    await result.current.mutateAsync(body);
  });
  expect(enqueue).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      moduleId: "M66",
      operation: "rollcall.record",
      mergeRule: "append-only",
      priority: "high",
      payload: body,
    }),
  );
  expect(send).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1), { timeout: 5000 });
});
