import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EventRegistrationResponseSchema } from "./m64";
import { useCheckInAttendee, useCreateEvent } from "./m64-writes";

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
const checkIn = {
  registrationId: "registration-test",
  input: {
    at: "2026-12-18T05:00:00Z",
    clientId: "a4b5c6d7-e8f9-4a14-9526-91a2b3c4d5e6",
    deviceId: "device-test",
  },
};
function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("queues an offline check-in and replays it once when online", async () => {
  let online = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  mocks.enqueue.mockImplementation(async (_db, _scope, entry) => ({ id: "queued", ...entry }));
  mocks.send.mockResolvedValue({ id: "sale-test" });
  mocks.flush.mockImplementation(async (_db, _scope, transport) => {
    const entry = mocks.enqueue.mock.calls[0]?.[2];
    if (entry) await transport(entry);
  });
  const { result } = renderHook(() => useCheckInAttendee(), { wrapper });
  await act(async () => {
    expect(await result.current.mutateAsync(checkIn)).toEqual({ queued: true, entryId: "queued" });
  });
  expect(mocks.enqueue).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      moduleId: "M64",
      operation: "event.checkin",
      mergeRule: "append-only",
      payload: checkIn,
    }),
  );
  expect(mocks.send).not.toHaveBeenCalled();
  online = true;
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1), { timeout: 5000 });
});

it("refuses online-only writes offline", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useCreateEvent(), { wrapper });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        campusId: null,
        title: "Event",
        kind: "cultural",
        startsAt: "2026-12-18T05:00:00Z",
        endsAt: "2026-12-18T06:00:00Z",
        venue: "Hall",
        audiences: ["learners"],
        capacity: null,
        ticketPrice: null,
        currency: null,
      }),
    ).rejects.toThrow("Connect to save");
  });
  expect(mocks.send).not.toHaveBeenCalled();
});

it("accepts a masked online registration but rejects unrelated invalid fields", () => {
  const row = {
    id: "registration-test",
    tenantId: "tenant-test",
    eventId: "event-test",
    attendeeKind: "learner",
    attendeeRefId: "learner-profile",
    guestName: null,
    status: "registered",
    ticketCount: 1,
    payment: "online",
    walletEntryId: null,
    providerReference: null,
    checkedInAt: null,
    clientId: null,
    createdAt: "2026-12-18T05:00:00Z",
    updatedAt: "2026-12-18T05:00:00Z",
  };
  expect(EventRegistrationResponseSchema.parse(row)).toEqual(row);
  expect(EventRegistrationResponseSchema.safeParse({ ...row, ticketCount: 0 }).success).toBe(false);
});
