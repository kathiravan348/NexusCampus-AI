import { CONTENT_ASSET, TENANT, mockDb } from "@nexus/mocks";
import { ApiRequestError } from "@nexus/services";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ContentAssetList } from "./ContentAssetList";

const link = vi.hoisted(() => ({ mutateAsync: vi.fn(), reset: vi.fn() }));

vi.mock("@nexus/services", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexus/services")>()),
  useContentAssetFileLink: () => link,
}));

async function renderList() {
  signInAs(persona(TENANT.riverside, "learner"));
  const asset = mockDb.contentAssets.find((row) => row.id === CONTENT_ASSET.rvFractionClip)!;
  const view = render(
    <AppProviders db={freshDb()}>
      <ContentAssetList assets={[asset]} />
    </AppProviders>,
  );
  const button = await screen.findByRole("button", {
    name: "Open file",
    description: asset.fileName,
  });
  return { asset, button, container: view.container };
}

describe("ContentAssetList (M31)", () => {
  afterEach(() => {
    link.mutateAsync.mockReset();
    link.reset.mockClear();
    vi.restoreAllMocks();
  });

  it("fetches the signed link on demand, opens it in a new tab and resets the mutation", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const url = "https://storage.example.test/content?signature=demo";
    link.mutateAsync.mockResolvedValue({ url });
    const { asset, button, container } = await renderList();

    expect(link.mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(link.mutateAsync).toHaveBeenCalledExactlyOnceWith(asset.id);
    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank", "noopener,noreferrer"),
    );
    expect(container.innerHTML).not.toContain(url);
    expect(link.reset).toHaveBeenCalledTimes(1);
  });

  it("shows an unavailable file message on a 404 and opens no tab", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    link.mutateAsync.mockRejectedValue(
      new ApiRequestError(404, { code: "not_found", message: "Missing file" }),
    );
    const { button } = await renderList();
    fireEvent.click(button);

    expect(await screen.findByRole("alert")).toHaveTextContent("File not available.");
    expect(open).not.toHaveBeenCalled();
    expect(link.reset).toHaveBeenCalledTimes(1);
  });
});
