import { LEARNER, MEDIA_ITEM, mockDb, PORTFOLIO, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/teaching/portfolios";

/** Riverside's plan has no M91; tests that need a learner persona switch it on. */
function enableRiversideM91() {
  mockDb.entitlements.push({
    tenantId: TENANT.riverside,
    moduleId: "M91",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

async function openTab(name: string) {
  const tab = await screen.findByRole("tab", { name });
  fireEvent.mouseDown(tab);
  await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
}

async function answer(choice: "Allow sharing" | "Do not share") {
  await openTab("Media sharing");
  fireEvent.change(await screen.findByLabelText("Child"), {
    target: { value: LEARNER.lsIshaan },
  });
  fireEvent.click(await screen.findByRole("radio", { name: choice }));
  fireEvent.click(screen.getByRole("button", { name: "Save answer" }));
  expect(await screen.findByText("Your answer was saved.")).toBeInTheDocument();
}

describe("PortfolioPage", () => {
  it("lets a guardian opt out of media sharing, which hides the media entry, and allow it again", async () => {
    renderApp(route, { as: persona(TENANT.littleSteps, "guardian"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Portfolios and media" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Photo or video")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Media library" })).not.toBeInTheDocument();

    await answer("Do not share");
    expect(await screen.findByText("Current answer: Not shared")).toBeInTheDocument();
    await openTab("Portfolios");
    expect(await screen.findByText("Observation")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Photo or video")).not.toBeInTheDocument());

    await answer("Allow sharing");
    expect(await screen.findByText("Current answer: Sharing allowed")).toBeInTheDocument();
    await openTab("Portfolios");
    expect(await screen.findByText("Photo or video")).toBeInTheDocument();
  });

  it("shows a teacher the media library with consent state and AI captions, and no sharing tab", async () => {
    const reflection = "Built the tallest tower so far and counted the blocks.";
    const media = mockDb.portfolioEntries.find((e) => e.portfolioId === PORTFOLIO.lsIshaan)!;
    mockDb.portfolioEntries.push({
      ...media,
      id: "pfe-ls-reflection",
      kind: "reflection",
      refId: null,
      reflection,
      addedByRole: "staff",
    });
    const item = mockDb.mediaItems.find((m) => m.id === MEDIA_ITEM.lsActivity)!;
    item.aiCaption = { text: "Blocks stacked into a tall tower.", tier: "multimodal" };
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.littleSteps, "teacher"), modules: MODULES });
      expect(await screen.findByText(reflection)).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Media sharing" })).not.toBeInTheDocument();
      await openTab("Media library");
      expect(await screen.findByText("AI caption")).toBeInTheDocument();
      expect(screen.getByText("Blocks stacked into a tall tower.")).toBeInTheDocument();
      expect(screen.getByText("Cleared to share")).toBeInTheDocument();
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(reflection);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("shows a learner only their own portfolios without staff or guardian tabs", async () => {
    enableRiversideM91();
    const mia = mockDb.portfolios.find((p) => p.id === PORTFOLIO.rvMia)!;
    renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    expect(await screen.findByText("No portfolios to show.")).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(mia.title))).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Media library" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Media sharing" })).not.toBeInTheDocument();
  });

  it("gives staff without portfolio access a no-access state", async () => {
    enableRiversideM91();
    const role = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    role.permissions = role.permissions.filter((p) => p !== "m91.portfolio.read");
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Portfolios and media" })).not.toBeInTheDocument();
  });

  it("keeps cached portfolios readable offline and disables saving an answer", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.littleSteps, "guardian"), modules: MODULES });
      expect(await screen.findByText("Observation")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      await openTab("Media sharing");
      expect(await screen.findByText("Saving needs a connection.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save answer" })).toBeDisabled();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
