import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/hr";

describe("ApplicantDetail & Staff edge cases (M47)", () => {
  it("shows rejection reason, missing CV, overridden AI suggestion and bias failure", async () => {
    const lucasSuggestion = mockDb.cvScreeningSuggestions.find(
      (s) => s.tenantId === TENANT.northbridge && s.decision === "overridden",
    );
    if (lucasSuggestion) {
      const idx = mockDb.cvScreeningSuggestions.indexOf(lucasSuggestion);
      mockDb.cvScreeningSuggestions[idx] = { ...lucasSuggestion, biasCheckPassed: false };
    }

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Recruitment" }));

    const jobList = await screen.findByRole("list", { name: "Job posts" });
    const lecturerRow = within(jobList).getByText("Lecturer in Computer Science").closest("li")!;
    fireEvent.click(within(lecturerRow).getByRole("button", { name: "View applicants" }));

    const appList = await screen.findByRole("list", { name: "Applicants" });

    // Rejected applicant (Owen Reed)
    const owenRow = within(appList).getByText("Owen Reed").closest("li")!;
    fireEvent.click(within(owenRow).getByRole("button", { name: "View applicant" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Owen Reed" })).toBeInTheDocument();
    expect(screen.getByText("Rejection reason: Not qualified")).toBeInTheDocument();
    expect(await screen.findByText("No-show")).toBeInTheDocument();
    expect(await screen.findByText("No CV screening suggestions yet")).toBeInTheDocument();

    // Applicant without CV (Nadia Hassan)
    fireEvent.click(screen.getByRole("button", { name: "Back to applicants" }));
    const appList2 = await screen.findByRole("list", { name: "Applicants" });
    const nadiaRow = within(appList2).getByText("Nadia Hassan").closest("li")!;
    fireEvent.click(within(nadiaRow).getByRole("button", { name: "View applicant" }));
    expect(await screen.findByText("No CV uploaded")).toBeInTheDocument();
    expect(await screen.findByText("Declined")).toBeInTheDocument();

    // Overridden AI suggestion with failed bias check (Lucas Meyer)
    fireEvent.click(screen.getByRole("button", { name: "Back to applicants" }));
    const appList3 = await screen.findByRole("list", { name: "Applicants" });
    const lucasRow = within(appList3).getByText("Lucas Meyer").closest("li")!;
    fireEvent.click(within(lucasRow).getByRole("button", { name: "View applicant" }));

    const suggestions = await screen.findByRole("list", { name: "CV screening suggestions" });
    expect(within(suggestions).getByText("AI suggestion — a person decides")).toBeInTheDocument();
    expect(within(suggestions).getByText("Overridden")).toBeInTheDocument();
    expect(within(suggestions).getByText("Bias check not passed")).toBeInTheDocument();
    expect(within(suggestions).getByText("Match band: Weak")).toBeInTheDocument();
    expect(within(suggestions).getByText(/^Decided by .+ on /)).toBeInTheDocument();
  });

  it("shows pending AI suggestion for Samir Kapoor without decider line", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Recruitment" }));
    const jobList = await screen.findByRole("list", { name: "Job posts" });
    fireEvent.click(within(jobList).getAllByRole("button", { name: "View applicants" })[0]!);
    const appList = await screen.findByRole("list", { name: "Applicants" });
    const samirRow = within(appList).getByText("Samir Kapoor").closest("li")!;
    fireEvent.click(within(samirRow).getByRole("button", { name: "View applicant" }));

    const suggestions = await screen.findByRole("list", { name: "CV screening suggestions" });
    expect(within(suggestions).getByText("AI suggestion — a person decides")).toBeInTheDocument();
    expect(within(suggestions).getByText("Pending")).toBeInTheDocument();
    expect(within(suggestions).getByText("Match band: Partial")).toBeInTheDocument();
    expect(within(suggestions).queryByText(/^Decided by /)).not.toBeInTheDocument();
  });

  it("shows left status and resignation reason for Harmony staff", async () => {
    renderApp(route, { as: persona(TENANT.harmony, "admin"), modules: MODULES });
    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    expect(within(staffList).getByText("Left")).toBeInTheDocument();
    expect(within(staffList).getByText("Reason: Resigned")).toBeInTheDocument();
  });
});
