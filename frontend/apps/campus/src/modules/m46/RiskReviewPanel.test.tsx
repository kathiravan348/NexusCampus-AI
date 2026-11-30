import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { RiskReviewPanel } from "./RiskReviewPanel";

const openScore = () =>
  mockDb.riskScores.find((s) => s.tenantId === TENANT.northbridge && s.status === "open")!;

function renderPanel(canReview: boolean) {
  signInAs(persona(TENANT.northbridge, "admin"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RiskReviewPanel scoreId={openScore().id} canReview={canReview} />
    </AppProviders>,
  );
}

describe("RiskReviewPanel", () => {
  it("explains every factor with its weight and source", async () => {
    const score = openScore();
    renderPanel(true);
    for (const factor of score.factors) {
      expect(await screen.findByText(factor.detail)).toBeInTheDocument();
      expect(screen.getAllByText(`From ${factor.sourceModule}`).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(`Model ${score.modelVersion}`)).toBeInTheDocument();
  });

  it("asks for a decision and explains a review someone else saved first", async () => {
    renderPanel(true);
    fireEvent.click(await screen.findByRole("button", { name: "Save review" }));
    expect(await screen.findByText("Choose Confirm or Dismiss.")).toBeInTheDocument();
    const score = openScore();
    score.status = "confirmed";
    score.reviewedAt = score.computedAt;
    score.reviewedByStaffProfileId = "rpf-someone";
    fireEvent.click(screen.getByRole("radio", { name: "Confirm" }));
    fireEvent.click(screen.getByRole("button", { name: "Save review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This score was already reviewed.");
  });

  it("shows no review form without an active staff profile", async () => {
    renderPanel(false);
    expect(await screen.findByText("Waiting for a person's review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save review" })).not.toBeInTheDocument();
  });
});
