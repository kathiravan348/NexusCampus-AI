import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SeriesRanks } from "./SeriesRanks";

function renderRanks(name: string) {
  const series = mockDb.testSeries.find((s) => s.name === name)!;
  signInAs(persona(TENANT.apex, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SeriesRanks series={series} />
    </AppProviders>,
  );
}

describe("SeriesRanks", () => {
  it("orders ranks and shows signed section scores", async () => {
    renderRanks("September Timed Mock");
    const ranks = await screen.findByRole("list", { name: "Ranks" });
    const rows = within(ranks).getAllByText(/^Rank \d of 2$/);
    expect(rows.map((row) => row.textContent)).toEqual(["Rank 1 of 2", "Rank 2 of 2"]);
    expect(within(ranks).getAllByText(/: -1 of /)).toHaveLength(2);
  });

  it("shows an empty state for a test without published ranks", async () => {
    renderRanks("Engineering Entrance Practice");
    expect(await screen.findByText("No ranks published for this test yet.")).toBeInTheDocument();
  });
});
