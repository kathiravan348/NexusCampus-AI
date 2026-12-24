import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { PosSaleInput } from "@nexus/contracts";
import { ApiRequestError } from "../client";
import { queryKeys } from "../keys";
import { NeedsConnectionError } from "../mutation";
import { useAddMenuItem, useRecordPosSale } from "./m54-writes";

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

const sale: PosSaleInput = {
  buyerKind: "guest",
  buyerRefId: null,
  campusId: "campus",
  lines: [{ itemId: "item", quantity: 1, unitPrice: 100 }],
  total: 100,
  currency: "GBP",
  payment: "cash",
  clientId: "a7837047-0150-4c23-8610-b9ed81566dc2",
  deviceId: "device",
  at: "2026-12-18T12:00:00Z",
  overrideReason: null,
};
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("queues offline with high priority and sends once when online", async () => {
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
  mocks.send.mockResolvedValue({ payment: "cash" });
  const { result } = renderHook(() => useRecordPosSale(), { wrapper });
  await act(async () => {
    await result.current.mutateAsync(sale);
  });
  expect(mocks.enqueue).toHaveBeenCalledWith(
    mocks.db,
    mocks.scope,
    expect.objectContaining({
      moduleId: "M54",
      operation: "pos.sale",
      mergeRule: "append-only",
      priority: "high",
      payload: sale,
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
  expect(mocks.send).toHaveBeenCalledWith("POST", "/pos-sales", sale, expect.anything(), {
    headers: expect.any(Object),
  });
});

it("refuses online-only writes offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useAddMenuItem(), { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        name: "Lunch",
        category: "main",
        price: 100,
        currency: "GBP",
        allergenTags: [],
        dietTags: [],
        active: true,
      }),
    ).rejects.toThrow("Connect to save");
  });
  expect(mocks.send).not.toHaveBeenCalled();
});

/** The till with a menu on the device; `tags` are the allergens the item lists, `null` = the item is unknown. */
function tillWith(tags: readonly string[] | null) {
  mocks.flush.mockResolvedValue(undefined);
  const client = new QueryClient();
  const items = tags === null ? [] : [{ id: "item", allergenTags: tags }];
  client.setQueryData(queryKeys.m54.menuItems(mocks.scope, null), { items });
  return renderHook(() => useRecordPosSale(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }).result;
}
const learnerSale: PosSaleInput = { ...sale, buyerKind: "learner", buyerRefId: "profile" };

it.each([
  ["lists allergens", ["milk"]],
  ["is not known here", null],
])("never keeps a learner's sale for later when the item %s", async (_, tags) => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const till = tillWith(tags);
  await act(async () => {
    await expect(till.current.mutateAsync(learnerSale)).rejects.toThrow(NeedsConnectionError);
  });
  expect(mocks.send).not.toHaveBeenCalled();

  // The line drops while the sale is on its way, or a campus server answers without internet.
  online.mockReturnValue(true);
  mocks.send.mockRejectedValue(new ApiRequestError(0, { code: "internal", message: "" }, true));
  await act(async () => {
    await expect(till.current.mutateAsync(learnerSale)).rejects.toThrow(NeedsConnectionError);
  });
  expect(mocks.send.mock.calls[0]?.[4]).toMatchObject({
    headers: { "X-Nexus-Online-Only": "1" },
  });
  expect(mocks.enqueue).not.toHaveBeenCalled();
});

it("keeps a learner's sale of items without allergens, and any staff sale", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  mocks.enqueue.mockResolvedValue({ id: "entry" });
  const plain = tillWith([]);
  const listed = tillWith(["milk"]);
  await act(async () => {
    await plain.current.mutateAsync(learnerSale);
    await listed.current.mutateAsync({ ...learnerSale, buyerKind: "staff" });
  });
  expect(mocks.enqueue).toHaveBeenCalledTimes(2);
});
