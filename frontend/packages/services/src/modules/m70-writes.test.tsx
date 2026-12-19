import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useRefundDonation, useSetAlumnusConsent } from "./m70-writes";
import { queryKeys } from "../keys";

const scope = { tenantId: "tenant-1", userId: "user-1" };
const send = vi.fn();
vi.mock("../query", () => ({
  useServices: () => ({ client: { send }, scope }),
}));

function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { wrapper, invalidate };
}

afterEach(() => {
  vi.restoreAllMocks();
  send.mockReset();
});

it("sends an online consent write with idempotency and invalidates M70 lists", async () => {
  const { wrapper, invalidate } = setup();
  send.mockResolvedValue({ id: "alumnus-1" });
  const { result } = renderHook(() => useSetAlumnusConsent(), { wrapper });
  act(() => result.current.mutate({ alumnusId: "alumnus-1", input: { consentToContact: true } }));
  await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 5000 });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/alumni/alumnus-1/consent",
    { consentToContact: true },
    expect.anything(),
    { headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) },
  );
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: queryKeys.m70.alumni(scope, null).slice(0, -2),
  });
});

it("refuses offline writes", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { wrapper } = setup();
  const { result } = renderHook(() => useRefundDonation(), { wrapper });
  act(() => result.current.mutate({ donationId: "donation-1" }));
  await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 });
  expect(send).not.toHaveBeenCalled();
});
