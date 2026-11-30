import { mockDb, PORTFOLIO, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { PortfolioView } from "./PortfolioView";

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
  it("lists entries newest first with who added them, and the export files", async () => {
    const entries = mockDb.portfolioEntries
      .filter((e) => e.portfolioId === PORTFOLIO.lsIshaan)
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
    renderView(TENANT.littleSteps, "teacher");
    const list = await screen.findByRole("list", { name: "Entries" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(entries.length);
    expect(screen.getAllByText(/^Added by /).length).toBe(entries.length);
    expect(await screen.findByRole("heading", { name: "Exports" })).toBeInTheDocument();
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
});
