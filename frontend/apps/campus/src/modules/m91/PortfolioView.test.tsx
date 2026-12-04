import { mockDb, PORTFOLIO, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { PortfolioView } from "./PortfolioView";

const fileLink = vi.hoisted(() => vi.fn());

vi.mock("@nexus/services", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexus/services")>()),
  useMediaFileLink: () => ({ mutateAsync: fileLink, reset: vi.fn() }),
}));

function renderView(tenant: string, role: string) {
  signInAs(persona(tenant, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PortfolioView />
    </AppProviders>,
  );
}

describe("PortfolioView", () => {
  afterEach(() => {
    fileLink.mockReset();
    vi.restoreAllMocks();
  });

  it("lists entries newest first with who added them, and the export files", async () => {
    const entries = mockDb.portfolioEntries
      .filter((e) => e.portfolioId === PORTFOLIO.lsIshaan)
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
    renderView(TENANT.littleSteps, "teacher");
    const list = await screen.findByRole("list", { name: "Entries" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(entries.length);
    expect(screen.getAllByText(/^Added by /).length).toBe(entries.length);
    expect(await screen.findByRole("heading", { name: "Exports" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request export" })).toBeEnabled();
    const exportsCount = mockDb.portfolioExports.filter(
      (x) => x.portfolioId === PORTFOLIO.lsIshaan,
    ).length;
    expect(await screen.findAllByText(/^(Being prepared|Ready|Failed|Expired)$/)).toHaveLength(
      exportsCount,
    );
  });

  it("shows the empty state when no portfolio is visible", async () => {
    mockDb.portfolios = mockDb.portfolios.filter((p) => p.tenantId !== TENANT.littleSteps);
    renderView(TENANT.littleSteps, "teacher");
    expect(await screen.findByText("No portfolios to show.")).toBeInTheDocument();
  });

  it("requests and opens files only on media entries", async () => {
    const url = "https://files.example.test/portfolio-media";
    fileLink.mockResolvedValueOnce({ url });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const mediaEntries = mockDb.portfolioEntries
      .filter((entry) => entry.portfolioId === PORTFOLIO.lsIshaan && entry.kind === "media")
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
    renderView(TENANT.littleSteps, "teacher");
    const list = await screen.findByRole("list", { name: "Entries" });
    const buttons = within(list).getAllByRole("button", { name: "Open file" });
    expect(buttons).toHaveLength(mediaEntries.length);
    fireEvent.click(buttons[0]!);
    expect(fileLink).toHaveBeenCalledExactlyOnceWith(mediaEntries[0]?.refId);
    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank", "noopener,noreferrer"),
    );
    expect(screen.queryByText(url)).not.toBeInTheDocument();
  });
});
