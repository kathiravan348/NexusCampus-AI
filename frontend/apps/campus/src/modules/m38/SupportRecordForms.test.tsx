import { mockDb, SUPPORT_PLAN, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SupportRecordForms } from "./SupportRecordForms";

function renderForm(kind: "session" | "progress") {
  signInAs({ ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira });
  const plan = mockDb.supportPlans.find((p) => p.id === SUPPORT_PLAN.rvReading)!;
  const goals = mockDb.supportGoals.filter((g) => g.planId === plan.id && g.status === "active");
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SupportRecordForms kind={kind} planId={plan.id} startOn={plan.startOn} goals={goals} />
    </AppProviders>,
  );
  return { plan, goals };
}

describe("SupportRecordForms", () => {
  it("checks minutes and counts note characters before saving a session", async () => {
    renderForm("session");
    expect(await screen.findByRole("option", { name: "No specific goal" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "601" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "abc" } });
    expect(screen.getByText("3 of 2000 characters")).toBeInTheDocument();
    const before = mockDb.supportSessions.length;
    fireEvent.click(screen.getByRole("button", { name: "Save session" }));
    expect(await screen.findByText("Enter 1 to 600 minutes.")).toBeInTheDocument();
    expect(mockDb.supportSessions).toHaveLength(before);
  });

  it("asks for a rating before saving progress", async () => {
    renderForm("progress");
    fireEvent.click(await screen.findByRole("button", { name: "Save progress" }));
    expect(await screen.findByText("Choose a rating.")).toBeInTheDocument();
  });

  it("explains a 409 when the plan stopped being active, without echoing the note", async () => {
    const { plan } = renderForm("session");
    const note = "Private reading observation";
    plan.status = "under_review";
    fireEvent.change(await screen.findByLabelText("Minutes"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Session date"), { target: { value: "2026-09-20" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: note } });
    fireEvent.click(screen.getByRole("button", { name: "Save session" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This plan is not active.");
    expect(alert.textContent).not.toContain(note);
  });
});
