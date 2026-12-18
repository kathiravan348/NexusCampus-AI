import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { usePlacementFileLink, useUploadPlacementFile } from "./m67-files";

const { get, send } = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock("../query", () => ({ useServices: () => ({ scope: {}, client: { get, send } }) }));

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it("refuses non-PDF and offline uploads", async () => {
  const { wrapper } = setup();
  const { result } = renderHook(useUploadPlacementFile, { wrapper });
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  try {
    await act(async () => {
      await expect(
        result.current.mutateAsync({
          file: new Blob([], { type: "image/png" }),
          kind: "resume",
          applicationId: null,
        }),
      ).rejects.toThrow("PDF required");
    });
    online.mockReturnValue(false);
    await act(async () => {
      await expect(
        result.current.mutateAsync({
          file: new Blob([], { type: "application/pdf" }),
          kind: "resume",
          applicationId: null,
        }),
      ).rejects.toThrow("Connect");
    });
    expect(send).not.toHaveBeenCalled();
  } finally {
    online.mockRestore();
  }
});

it("leaves signed links out of query and mutation caches after unmount", async () => {
  const { client, wrapper } = setup();
  const link = {
    url: "https://storage.invalid/m67/files/token",
    expiresAt: "2099-01-01T00:00:00Z",
  };
  get.mockResolvedValueOnce(link);
  const { result, unmount } = renderHook(usePlacementFileLink, { wrapper });
  await act(async () => {
    expect(await result.current.mutateAsync("file")).toEqual(link);
  });
  expect(client.getQueryCache().getAll()).toEqual([]);
  unmount();
  await waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]));
});
