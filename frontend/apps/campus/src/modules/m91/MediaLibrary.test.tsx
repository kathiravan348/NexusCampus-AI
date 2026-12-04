import { MEDIA_ITEM, mockDb, TENANT } from "@nexus/mocks";
import { ApiRequestError, createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { MediaLibrary } from "./MediaLibrary";

const mocks = vi.hoisted(() => ({
  fileLink: vi.fn(),
  identity: vi.fn(),
  canManage: true,
}));

vi.mock("@nexus/services", async (importOriginal) => {
  const services = await importOriginal<typeof import("@nexus/services")>();
  return {
    ...services,
    useMe() {
      const me = services.useMe();
      if (!me.data) return me;
      const permissions = me.data.permissions.filter((value) => value !== "m91.media.manage");
      if (mocks.canManage) permissions.push("m91.media.manage");
      mocks.identity(permissions);
      return { ...me, data: { ...me.data, permissions } };
    },
    useMediaFileLink: () => ({ mutateAsync: mocks.fileLink, reset: vi.fn() }),
  };
});

function renderLibrary() {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MediaLibrary />
    </AppProviders>,
  );
}

describe("MediaLibrary", () => {
  afterEach(() => {
    mocks.canManage = true;
    mocks.identity.mockReset();
    mocks.fileLink.mockReset();
    vi.restoreAllMocks();
  });

  it("shows consent state, visibility and a tagged count, never learner names", async () => {
    const items = mockDb.mediaItems.filter((m) => m.tenantId === TENANT.littleSteps);
    renderLibrary();
    const list = await screen.findByRole("list", { name: "Media items" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(items.length);
    expect(screen.getByText("block-tower.jpg")).toBeInTheDocument();
    expect(within(list).getByText("Families of tagged learners")).toBeInTheDocument();
    expect(within(list).getByText("Staff only")).toBeInTheDocument();
    expect(screen.getByText("1 learner tagged")).toBeInTheDocument();
    expect(screen.getByText("2 learners tagged")).toBeInTheDocument();
    expect(within(list).queryByText(/Ishaan|Kavya/)).not.toBeInTheDocument();
  });

  it("labels AI captions", async () => {
    const item = mockDb.mediaItems.find((m) => m.id === MEDIA_ITEM.lsActivity)!;
    item.aiCaption = { text: "Blocks stacked into a tall tower.", tier: "multimodal" };
    renderLibrary();
    const label = await screen.findByText("AI caption");
    expect(label.closest("p")).toHaveTextContent("Blocks stacked into a tall tower.");
  });

  it("shows the empty state", async () => {
    mockDb.mediaItems = mockDb.mediaItems.filter((m) => m.tenantId !== TENANT.littleSteps);
    renderLibrary();
    expect(await screen.findByText("No photos or videos yet.")).toBeInTheDocument();
    expect(await screen.findByRole("form", { name: "Upload media" })).toBeVisible();
  });

  it("keeps the upload form hidden for a media reader without manage access", async () => {
    mocks.canManage = false;
    renderLibrary();
    expect(await screen.findByRole("list", { name: "Media items" })).toBeVisible();
    await waitFor(() => expect(mocks.identity).toHaveBeenCalled());
    expect(screen.queryByRole("form", { name: "Upload media" })).not.toBeInTheDocument();
  });

  it("opens a signed link and shows an unavailable message on 404", async () => {
    const url = "https://files.example.test/signed";
    mocks.fileLink
      .mockResolvedValueOnce({ url })
      .mockRejectedValueOnce(
        new ApiRequestError(404, { code: "not_found", message: "File not found" }),
      );
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderLibrary();
    const list = await screen.findByRole("list", { name: "Media items" });
    const item = within(list).getByText("block-tower.jpg").closest("li")!;
    const button = within(item).getByRole("button", { name: "Open file" });
    fireEvent.click(button);
    expect(mocks.fileLink).toHaveBeenCalledExactlyOnceWith(MEDIA_ITEM.lsActivity);
    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank", "noopener,noreferrer"),
    );
    expect(screen.queryByText(url)).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(await within(item).findByRole("alert")).toHaveTextContent("File not available.");
    expect(open).toHaveBeenCalledTimes(1);
  });
});
