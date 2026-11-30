import { LEARNER, mockDb, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { MediaConsentForm } from "./MediaConsentForm";

function renderForm() {
  signInAs(persona(TENANT.littleSteps, "guardian"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MediaConsentForm />
    </AppProviders>,
  );
}

async function pick(learnerId: string) {
  fireEvent.change(await screen.findByLabelText("Child"), { target: { value: learnerId } });
}

describe("MediaConsentForm", () => {
  it("shows the child's current answer and asks for a choice before saving", async () => {
    renderForm();
    await pick(LEARNER.lsIshaan);
    expect(await screen.findByTestId("m91-current")).toHaveTextContent(/^Current answer: /);
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(await screen.findByText("Choose an answer first.")).toBeInTheDocument();
  });

  it("shows Not answered yet for a child without an answer", async () => {
    mockDb.learnerMediaConsents = mockDb.learnerMediaConsents.filter(
      (row) => row.learnerId !== LEARNER.lsRohan,
    );
    renderForm();
    await pick(LEARNER.lsRohan);
    expect(await screen.findByText("Current answer: Not answered yet")).toBeInTheDocument();
  });

  it("explains a 404 when the guardian may not answer for this child", async () => {
    const personId = mockDb.users.find((u) => u.id === USER.lsSunita)!.personId;
    for (const rel of mockDb.guardianRelationships)
      if (rel.guardianPersonId === personId) rel.parentalResponsibility = false;
    renderForm();
    await pick(LEARNER.lsIshaan);
    fireEvent.click(screen.getByRole("radio", { name: "Do not share" }));
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You cannot answer for this child.");
  });
});
