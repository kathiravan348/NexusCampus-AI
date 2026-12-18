import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useDecideMobilityChecklist } from "./m69-writes";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../query", () => ({
  useServices: () => ({ client: { send }, scope: { tenantId: "tenant", userId: "user" } }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("refuses offline writes and sends online decisions with idempotency", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useDecideMobilityChecklist(), { wrapper });
  const vars = { checklistId: "checklist", input: { decision: "accepted" as const } };
  await act(async () => {
    await expect(result.current.mutateAsync(vars)).rejects.toThrow("Connect to save");
  });
  expect(send).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  send.mockResolvedValue({ id: "checklist" });
  await act(async () => {
    await result.current.mutateAsync(vars);
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1), { timeout: 5000 });
  expect(send).toHaveBeenCalledWith(
    "POST",
    "/mobility-checklists/checklist/decide",
    vars.input,
    expect.anything(),
    {
      headers: expect.objectContaining({ "Idempotency-Key": expect.any(String) }),
    },
  );
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["t", "tenant", "u", "user", "m69"] });
  client.clear();
});
