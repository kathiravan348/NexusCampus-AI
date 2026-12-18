import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCreateRecruiter } from "./m67-writes";

const send = vi.hoisted(() => vi.fn());
vi.mock("../query", () => ({
  useServices: () => ({ client: { send }, scope: { tenantId: "tenant", userId: "user" } }),
}));

const data = {
  name: "Example recruiter",
  sector: "Technology",
  website: null,
  contactName: "Recruiting team",
  contactEmail: "team@example.com",
};

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useCreateRecruiter(), { wrapper }) };
}

afterEach(() => {
  vi.restoreAllMocks();
  send.mockReset();
});

describe("M67 mutation hooks", () => {
  it("refuses an offline write", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { result } = setup();
    act(() => result.current.mutate(data));
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends an idempotent write and invalidates cached recruiters", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    send.mockResolvedValue({ ...data, id: "recruiter", tenantId: "tenant", status: "active" });
    const { result, client } = setup();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    act(() => result.current.mutate(data));
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 5000 });
    expect(send).toHaveBeenCalledWith(
      "POST", "/recruiters", data, expect.anything(),
      { headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }) },
    );
    expect(invalidate).toHaveBeenCalled();
  });
});
