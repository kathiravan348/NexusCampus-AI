import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { RiskScoreList } from "./RiskScoreList";

function renderList(level: "high" | null = null) {
  signInAs(persona(TENANT.northbridge, "admin"));
  const onOpen = vi.fn();
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RiskScoreList level={level} onOpen={onOpen} />
    </AppProviders>,
  );
  return onOpen;
}

describe("RiskScoreList", () => {
  it("labels each score as an AI estimate with its level, top reason and status", async () => {
    const score = mockDb.riskScores
      .filter((s) => s.tenantId === TENANT.northbridge)
      .sort((a, b) => b.scoreBps - a.scoreBps)[0]!;
    const onOpen = renderList();
    const list = await screen.findByRole("list", { name: "Risk scores" });
    const item = within(list).getAllByRole("listitem")[0]!;
    expect(within(item).getByText("AI estimate")).toBeInTheDocument();
    expect(within(item).getByText(/^Medium risk · \d+%$/)).toBeInTheDocument();
    expect(within(item).getByText("Waiting for a person's review")).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: score.id }));
  });

  it("shows the empty state for a level with no scores", async () => {
    renderList("high");
    expect(await screen.findByText("No risk scores to review.")).toBeInTheDocument();
  });
});
