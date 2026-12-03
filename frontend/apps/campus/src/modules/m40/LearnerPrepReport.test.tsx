import { mockDb, TENANT, WEAK_TOPIC_PLAN } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LearnerPrepReport } from "./LearnerPrepReport";

function renderReport() {
  signInAs(persona(TENANT.apex, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LearnerPrepReport />
    </AppProviders>,
  );
}

describe("LearnerPrepReport", () => {
  it("shows a shared AI plan with its outcome and a draft report", async () => {
    const shared = mockDb.weakTopicPlans.find((p) => p.status === "shared")!;
    const outcome = mockDb.outcomes.find((o) => o.id === shared.topics[0]!.outcomeId)!;
    renderReport();
    fireEvent.change(await screen.findByLabelText("Student"), {
      target: { value: shared.learnerId },
    });
    expect(await screen.findByText(/^Shared with the learner on /)).toBeInTheDocument();
    expect(screen.getByText(shared.topics[0]!.reason)).toBeInTheDocument();
    expect(await screen.findByText(`${outcome.code} — ${outcome.statement}`)).toBeInTheDocument();
    expect(screen.getByText("5 practice items suggested")).toBeInTheDocument();
    expect(screen.getByText("No parent reports.")).toBeInTheDocument();

    const draft = mockDb.parentReports.find((r) => r.status === "draft")!;
    fireEvent.change(screen.getByLabelText("Student"), { target: { value: draft.learnerId } });
    expect(await screen.findByText("Draft — not sent")).toBeInTheDocument();
    expect(screen.getByText("Average percentile: 50")).toBeInTheDocument();
    expect(screen.getByText("1 test taken")).toBeInTheDocument();
  });
  it("shares a draft AI plan after a confirm that says it is AI-made", async () => {
    const draft = mockDb.weakTopicPlans.find((p) => p.id === WEAK_TOPIC_PLAN.axDraft)!;
    renderReport();
    fireEvent.change(await screen.findByLabelText("Student"), {
      target: { value: draft.learnerId },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Share plan" }));
    expect(
      screen.getByText("This plan was made by AI. Share it with the learner?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, continue" }));
    const plan = () => mockDb.weakTopicPlans.find((p) => p.id === draft.id)!;
    await waitFor(() => expect(plan().status).toBe("shared"));
    expect(plan().sharedByStaffProfileId).not.toBeNull();
    expect(await screen.findByText(/^Shared with the learner on /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share plan" })).not.toBeInTheDocument();
  });
});
