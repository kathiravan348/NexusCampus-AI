// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useRecordAccessTap, useTopUpWallet } from "./m56-writes";

const { send, enqueue, flush, scope } = vi.hoisted(() => ({
  send: vi.fn(),
  enqueue: vi.fn(),
  flush: vi.fn(),
  scope: { tenantId: "tenant-1", userId: "user-1" },
}));

vi.mock("../query", () => ({
  useServices: () => ({ client: { send }, scope, db: {} }),
}));
vi.mock("@nexus/offline", () => ({
  enqueueWrite: enqueue,
  flushOutbox: flush,
}));

const originalOnline = navigator.onLine;
afterEach(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: originalOnline });
  vi.clearAllMocks();
});

function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

it("queues an offline access tap and replays it through the append-only sender", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const body = {
    cardId: "card-1",
    readerId: "reader-1",
    at: new Date().toISOString(),
    result: "granted" as const,
    deniedReason: null,
    clientId: crypto.randomUUID(),
    deviceId: "device-1",
  };
  enqueue.mockResolvedValue({ id: "queued-1" });
  flush.mockImplementation(async (_db, _scope, transport) => {
    await transport({
      moduleId: "M56",
      operation: "access.tap",
      payload: body,
      idempotencyKey: "replay-key",
    });
  });
  send.mockResolvedValue({ ...body, tenantId: scope.tenantId, id: "tap-1" });
  const { result } = renderHook(useRecordAccessTap, { wrapper });
  await act(async () => {
    await result.current.mutateAsync(body);
  });
  expect(enqueue).toHaveBeenCalledWith(
    expect.anything(),
    scope,
    expect.objectContaining({
      moduleId: "M56",
      operation: "access.tap",
      mergeRule: "append-only",
      payload: body,
    }),
  );
  expect(send).not.toHaveBeenCalled();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1), { timeout: 5000 });
});

it("refuses an offline top-up", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const { result } = renderHook(useTopUpWallet, { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        walletId: "wallet-1",
        input: { amount: 100, currency: "INR", provider: "demo", providerReference: "ref" },
      }),
    ).rejects.toThrow("Connect to save");
  });
  expect(send).not.toHaveBeenCalled();
});
