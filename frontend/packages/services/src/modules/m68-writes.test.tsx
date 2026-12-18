import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { LogbookWeekInput } from "@nexus/contracts";
import { useApproveLogbookWeek, useSaveLogbookWeek } from "./m68-writes";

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

const scan: LogbookWeekInput = {
  internshipId: "internship",
  weekStarting: "2026-12-14",
  tasks: "Tasks",
  learning: "Learning",
  hours: 20,
  submit: true,
  clientId: "a7837047-0150-4c23-8610-b9ed81566dc2",
  deviceId: "device",
};
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("queues offline and sends once when online", async () => {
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
  const { result } = renderHook(() => useSaveLogbookWeek(), { wrapper });
  await act(async () => {
    await result.current.mutateAsync(scan);
  });
  expect(mocks.enqueue).toHaveBeenCalledWith(
    mocks.db,
    mocks.scope,
    expect.objectContaining({
      moduleId: "M68",
      operation: "logbook.week",
      mergeRule: "lww-audited",
      payload: scan,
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
  expect(mocks.send).toHaveBeenCalledWith("POST", "/logbook-entries", scan, expect.anything(), {
    headers: expect.any(Object),
  });
});

it("refuses online-only writes offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useApproveLogbookWeek(), { wrapper });
  await act(async () => {
    await expect(result.current.mutateAsync({ entryId: "entry" })).rejects.toThrow(
      "Connect to save",
    );
  });
  expect(mocks.send).not.toHaveBeenCalled();
});
