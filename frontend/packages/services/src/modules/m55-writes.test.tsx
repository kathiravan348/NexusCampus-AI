import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { queryKeys } from "../keys";
import { useCreateShopProduct, usePlaceShopOrder, useRecordShopSale } from "./m55-writes";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  enqueue: vi.fn(),
  flush: vi.fn(),
}));
vi.mock("../query", () => {
  const services = {
    client: { send: mocks.send },
    scope: { tenantId: "tenant-test", userId: "user-test" },
    db: {},
  };
  return { useServices: () => services };
});
vi.mock("@nexus/offline", () => ({
  enqueueWrite: mocks.enqueue,
  flushOutbox: mocks.flush,
}));
const sale = {
  campusId: "campus-test",
  kind: "sale" as const,
  returnsSaleId: null,
  lines: [{ variantId: "variant-test", quantity: 1, unitPrice: 100 }],
  total: 100,
  currency: "GBP",
  payment: "cash" as const,
  walletId: null,
  at: "2026-12-18T05:00:00Z",
  clientId: "a4b5c6d7-e8f9-4a14-9526-91a2b3c4d5e6",
  deviceId: "device-test",
};
function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("queues an offline sale and replays it once when online", async () => {
  let online = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  mocks.enqueue.mockImplementation(async (_db, _scope, entry) => ({ id: "queued", ...entry }));
  mocks.send.mockResolvedValue({ id: "sale-test" });
  mocks.flush.mockImplementation(async (_db, _scope, transport) => {
    const entry = mocks.enqueue.mock.calls[0]?.[2];
    if (entry) await transport(entry);
  });
  const { result } = renderHook(() => useRecordShopSale(), { wrapper });
  await act(async () => {
    expect(await result.current.mutateAsync(sale)).toEqual({ queued: true, entryId: "queued" });
  });
  expect(mocks.enqueue).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      moduleId: "M55",
      operation: "shop.sale",
      mergeRule: "append-only",
      payload: sale,
    }),
  );
  expect(mocks.send).not.toHaveBeenCalled();
  online = true;
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
});

it("refuses online-only writes offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useCreateShopProduct(), { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        campusId: null,
        name: "Book",
        category: "books",
        gradeLevels: [],
        active: true,
      }),
    ).rejects.toThrow("Connect to save");
  });
  expect(mocks.send).not.toHaveBeenCalled();
});

it("invalidates M57 stock queries after a till sale and after a wallet order", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  mocks.enqueue.mockImplementation(async (_db, _scope, entry) => ({ id: "queued", ...entry }));
  mocks.flush.mockImplementation(async (_db, _scope, transport) => {
    const entry = mocks.enqueue.mock.calls.at(-1)?.[2];
    if (entry) await transport(entry);
  });
  mocks.send.mockResolvedValue({ id: "ok" });

  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const qcWrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const scope = { tenantId: "tenant-test", userId: "user-test" };
  const expectedM57 = [
    queryKeys.m57.stockLevels(scope, null).slice(0, -1),
    queryKeys.m57.stockMovements(scope, null, null).slice(0, -2),
    queryKeys.m57.stockItems(scope),
  ];

  const saleHook = renderHook(() => useRecordShopSale(), { wrapper: qcWrapper });
  await act(async () => {
    await saleHook.result.current.mutateAsync(sale);
  });
  for (const key of expectedM57) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
  }

  invalidate.mockClear();
  const orderHook = renderHook(() => usePlaceShopOrder(), { wrapper: qcWrapper });
  await act(async () => {
    await orderHook.result.current.mutateAsync({
      campusId: "campus-test",
      learnerId: "learner-test",
      lines: [{ variantId: "variant-test", quantity: 1 }],
      payment: "wallet",
      providerReference: null,
    });
  });
  for (const key of expectedM57) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
  }
});
