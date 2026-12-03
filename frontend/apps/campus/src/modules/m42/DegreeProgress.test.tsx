import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DegreeProgress } from "./DegreeProgress";

function renderProgress(role: string) {
  signInAs(persona(TENANT.northbridge, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DegreeProgress />
    </AppProviders>,
  );
}

describe("DegreeProgress", () => {
  it("shows an unmet rule, open milestones and reviewed AI advice", async () => {
    const reviewed = mockDb.pathAdvice.find((row) => row.status === "reviewed")!;
    renderProgress("teacher");
    fireEvent.change(await screen.findByLabelText(/^(Learner|Student)$/), {
      target: { value: reviewed.learnerId },
    });
    expect(await screen.findByText(reviewed.suggestions[0]!.reason)).toBeInTheDocument();
    expect(screen.getByText(/^Reviewed by an advisor on /)).toBeInTheDocument();
    expect(screen.getByText("Not met")).toBeInTheDocument();
    expect(screen.getByText("Not yet eligible to graduate")).toBeInTheDocument();
    expect(screen.getByText("12 of 18 credits earned")).toBeInTheDocument();
    expect(screen.getByText("GPA 3.6 of 4")).toBeInTheDocument();
    expect(screen.getByText(/^Examiner response — due on /)).toBeInTheDocument();
    expect(screen.getByText(/^Literature review — done on /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as reviewed" })).not.toBeInTheDocument();
  });

  it("lets an advisor mark draft AI advice as reviewed after the AI confirm", async () => {
    const draft = mockDb.pathAdvice.find((row) => row.status === "draft")!;
    renderProgress("admin");
    fireEvent.change(await screen.findByLabelText(/^(Learner|Student)$/), {
      target: { value: draft.learnerId },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Mark as reviewed" }));
    expect(
      screen.getByText("This advice was made by AI. Mark it as reviewed by you?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, continue" }));
    const advice = () => mockDb.pathAdvice.find((row) => row.id === draft.id)!;
    await waitFor(() => expect(advice().status).toBe("reviewed"));
    expect(advice().reviewedByStaffProfileId).not.toBeNull();
    expect(await screen.findByText(/^Reviewed by an advisor on /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as reviewed" })).not.toBeInTheDocument();
  });
});
