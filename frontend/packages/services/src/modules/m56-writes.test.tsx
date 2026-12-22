// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  useBulkOpenWallets,
  useIssueCampusCard,
  useOpenWallet,
  useRecordAccessTap,
  useReplaceCampusCard,
  useTopUpWallet,
} from "./m56-writes";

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

it("issues a campus card with POST /campus-cards, exact body, and Idempotency-Key", async () => {
  const input = {
    holderKind: "learner" as const,
    holderRefId: "rp-1",
    cardNumberLast4: "4321",
    form: "physical" as const,
    expiresOn: "2028-12-31",
  };
  send.mockResolvedValue({
    id: "card-new",
    tenantId: scope.tenantId,
    ...input,
    status: "active",
    issuedOn: "2026-12-22",
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:00:00.000Z",
  });
  const { result } = renderHook(useIssueCampusCard, { wrapper });
  await act(async () => {
    await result.current.mutateAsync(input);
  });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/campus-cards",
    input,
    expect.anything(),
    expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
    }),
  );
  const body = send.mock.calls[0]?.[2] as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual([
    "cardNumberLast4",
    "expiresOn",
    "form",
    "holderKind",
    "holderRefId",
  ]);
});

it("replaces a campus card with cardId in the path only and Idempotency-Key", async () => {
  const input = {
    cardNumberLast4: "9876",
    form: "virtual" as const,
    expiresOn: null,
  };
  send.mockResolvedValue({
    id: "card-replaced",
    tenantId: scope.tenantId,
    holderKind: "learner",
    holderRefId: "rp-1",
    ...input,
    status: "active",
    issuedOn: "2026-12-22",
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:00:00.000Z",
  });
  const { result } = renderHook(useReplaceCampusCard, { wrapper });
  await act(async () => {
    await result.current.mutateAsync({ cardId: "card-1", ...input });
  });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/campus-cards/card-1/replace",
    input,
    expect.anything(),
    expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
    }),
  );
  const body = send.mock.calls[0]?.[2] as Record<string, unknown>;
  expect(body).not.toHaveProperty("cardId");
  expect(Object.keys(body).sort()).toEqual(["cardNumberLast4", "expiresOn", "form"]);
});

it("opens a single wallet with POST /wallets, exact body, and Idempotency-Key", async () => {
  const input = {
    holderKind: "learner" as const,
    holderRefId: "rp-1",
    currency: "USD",
    lowBalanceAlert: null,
  };
  send.mockResolvedValue({
    id: "wal-new",
    tenantId: scope.tenantId,
    ...input,
    balance: 0,
    status: "active",
    updatedAt: "2026-12-22T00:00:00.000Z",
  });
  const { result } = renderHook(useOpenWallet, { wrapper });
  await act(async () => {
    await result.current.mutateAsync(input);
  });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/wallets",
    input,
    expect.anything(),
    expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
    }),
  );
  const body = send.mock.calls[0]?.[2] as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual([
    "currency",
    "holderKind",
    "holderRefId",
    "lowBalanceAlert",
  ]);
});

it("opens wallets in bulk with POST /wallets/bulk-open, exact body, and Idempotency-Key", async () => {
  const input = {
    holderKind: "learner" as const,
    currency: "USD",
    holderRefIds: ["rp-1", "rp-2"],
  };
  send.mockResolvedValue({ opened: [], skippedHolderRefIds: [] });
  const { result } = renderHook(useBulkOpenWallets, { wrapper });
  await act(async () => {
    await result.current.mutateAsync(input);
  });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/wallets/bulk-open",
    input,
    expect.anything(),
    expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
    }),
  );
  const body = send.mock.calls[0]?.[2] as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(["currency", "holderKind", "holderRefIds"]);
});
