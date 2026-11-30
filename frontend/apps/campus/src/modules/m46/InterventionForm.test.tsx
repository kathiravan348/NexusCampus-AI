import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { InterventionForm } from "./InterventionForm";

function renderForm() {
  const who = persona(TENANT.northbridge, "admin");
  signInAs(who);
  const score = mockDb.riskScores.find((s) => s.tenantId === TENANT.northbridge)!;
  const personId = mockDb.users.find((u) => u.id === who.userId)!.personId;
  const staff = mockDb.roleProfiles.find(
    (p) => p.tenantId === TENANT.northbridge && p.personId === personId && p.kind === "staff",
  )!;
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <InterventionForm
        learnerId={score.learnerId}
        riskScoreId={score.id}
        staffProfileId={staff.id}
      />
    </AppProviders>,
  );
  return score;
}

describe("InterventionForm", () => {
  it("needs a title and a review date on or after the start", async () => {
    renderForm();
    fireEvent.change(await screen.findByLabelText("Start date"), {
      target: { value: "2026-10-10" },
    });
    fireEvent.change(screen.getByLabelText("Review date"), { target: { value: "2026-10-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save intervention" }));
    expect(await screen.findByText("Enter a title of up to 200 characters.")).toBeInTheDocument();
    expect(
      screen.getByText("The review date cannot be before the start date."),
    ).toBeInTheDocument();
  });

  it("saves an intervention without a link to the score when unticked", async () => {
    const score = renderForm();
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Family call" } });
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "family_contact" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Link to this risk score" }));
    fireEvent.click(screen.getByRole("button", { name: "Save intervention" }));
    expect(await screen.findByText("Intervention saved.")).toBeInTheDocument();
    expect(mockDb.interventions.find((i) => i.title === "Family call")).toMatchObject({
      learnerId: score.learnerId,
      riskScoreId: null,
      kind: "family_contact",
    });
  });
});
