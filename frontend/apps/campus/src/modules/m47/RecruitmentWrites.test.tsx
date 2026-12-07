import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/hr";

async function openRecruitment() {
  renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  const tab = await screen.findByRole("tab", { name: "Recruitment" });
  fireEvent.mouseDown(tab);
  return screen.findByRole("list", { name: "Job posts" });
}

async function openApplicant(fullName: string) {
  const jobList = await openRecruitment();
  const teacherRow = within(jobList).getByText("Subject Teacher — Secondary").closest("li")!;
  fireEvent.click(within(teacherRow).getByRole("button", { name: "View applicants" }));
  const appList = await screen.findByRole("list", { name: "Applicants" });
  const row = within(appList).getByText(fullName).closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "View applicant" }));
  await screen.findByRole("heading", { level: 2, name: fullName });
}

function stripRiversidePermission(permission: string) {
  for (let i = 0; i < mockDb.roles.length; i += 1) {
    const role = mockDb.roles[i]!;
    if (role.tenantId === TENANT.riverside) {
      mockDb.roles[i] = {
        ...role,
        permissions: role.permissions.filter((p) => p !== permission),
      };
    }
  }
}

async function findNotice(text: string) {
  const el = await screen.findByText(text);
  expect(el).toHaveAttribute("role", "status");
  expect(el.closest('[aria-live="polite"]')).not.toBeNull();
  return el;
}

describe("M47 recruitment write controls", () => {
  it("publishes a draft job post and closes it with confirmation and focus return", async () => {
    const jobList = await openRecruitment();
    const labRow = within(jobList).getByText("Science Laboratory Technician").closest("li")!;

    // Cancel returns focus to the trigger
    const publishTrigger = within(labRow).getByRole("button", { name: "Publish" });
    publishTrigger.focus();
    fireEvent.click(publishTrigger);
    const cancelDialog = await screen.findByRole("dialog", { name: "Publish job post" });
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(document.activeElement).toBe(publishTrigger);

    // Confirm publish
    fireEvent.click(publishTrigger);
    const pubDialog = await screen.findByRole("dialog", { name: "Publish job post" });
    fireEvent.click(within(pubDialog).getByRole("button", { name: "Publish job post" }));

    expect(await findNotice("Job post published.")).toBeInTheDocument();
    expect(await within(labRow).findByText("Published")).toBeInTheDocument();

    // Confirm close
    fireEvent.click(within(labRow).getByRole("button", { name: "Close job post" }));
    const closeDialog = await screen.findByRole("dialog", { name: "Close job post" });
    fireEvent.click(within(closeDialog).getByRole("button", { name: "Close job post" }));

    expect(await findNotice("Job post closed.")).toBeInTheDocument();
    expect(await within(labRow).findByText("Closed")).toBeInTheDocument();
    expect(within(labRow).queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(
      within(labRow).queryByRole("button", { name: "Close job post" }),
    ).not.toBeInTheDocument();
  });

  it("moves an applicant one stage, rejects with required reason, and withdraws", async () => {
    await openApplicant("Claire Foster");

    // Advance one stage: applied -> screening
    fireEvent.click(screen.getByRole("button", { name: "Move to Screening" }));
    const status = await findNotice("Applicant stage updated.");
    expect(status.textContent).not.toContain("Claire");
    expect(await screen.findByRole("button", { name: "Move to Interview" })).toBeInTheDocument();

    // Reject without reason -> field error, then select reason and submit
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const rejectDialog = await screen.findByRole("dialog", { name: "Reject applicant" });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject applicant" }));
    expect(await within(rejectDialog).findByText("Choose a rejection reason.")).toBeInTheDocument();

    fireEvent.change(within(rejectDialog).getByLabelText(/Rejection reason/), {
      target: { value: "not_qualified" },
    });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject applicant" }));

    expect(await findNotice("Applicant marked as rejected.")).toBeInTheDocument();
    expect(await screen.findByText("Rejection reason: Not qualified")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Withdraw applicant" })).not.toBeInTheDocument();

    // Back to applicants, open Samir Kapoor and withdraw
    fireEvent.click(screen.getByRole("button", { name: "Back to applicants" }));
    const appList = await screen.findByRole("list", { name: "Applicants" });
    const samirRow = within(appList).getByText("Samir Kapoor").closest("li")!;
    fireEvent.click(within(samirRow).getByRole("button", { name: "View applicant" }));
    await screen.findByRole("heading", { level: 2, name: "Samir Kapoor" });

    fireEvent.click(screen.getByRole("button", { name: "Withdraw applicant" }));
    const withdrawDialog = await screen.findByRole("dialog", {
      name: "Mark applicant as withdrawn",
    });
    fireEvent.click(within(withdrawDialog).getByRole("button", { name: "Mark withdrawn" }));

    expect(await findNotice("Applicant marked as withdrawn.")).toBeInTheDocument();
    await waitFor(
      () =>
        expect(screen.queryByRole("button", { name: "Move to Interview" })).not.toBeInTheDocument(),
      { timeout: 5000 },
    );
  });

  it("sends an offer, records accepted so Hire shows, and records a done interview", async () => {
    await openApplicant("Hannah Brooks");

    // Record scheduled interview outcome: done requires recommendation
    const interviews = await screen.findByRole("list", { name: "Interviews" });
    fireEvent.click(within(interviews).getByRole("button", { name: "Record outcome" }));
    const dialog = await screen.findByRole("dialog", { name: "Record interview outcome" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save outcome" }));
    expect(
      await within(dialog).findByText("Choose a recommendation for a completed interview."),
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Recommendation/), {
      target: { value: "hire" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save outcome" }));

    expect(await findNotice("Interview outcome recorded.")).toBeInTheDocument();
    expect(await within(interviews).findByText("Recommendation: Hire")).toBeInTheDocument();
    expect(
      within(interviews).queryByRole("button", { name: "Record outcome" }),
    ).not.toBeInTheDocument();

    // Send Hannah's draft offer, then withdraw it
    const offers = await screen.findByRole("list", { name: "Offers" });
    fireEvent.click(within(offers).getByRole("button", { name: "Send offer" }));
    expect(await findNotice("Offer sent.")).toBeInTheDocument();
    expect(
      await within(offers).findByRole("button", { name: "Record accepted" }),
    ).toBeInTheDocument();
    fireEvent.click(within(offers).getByRole("button", { name: "Withdraw offer" }));
    const withdrawOfferDialog = await screen.findByRole("dialog", { name: "Withdraw offer" });
    fireEvent.click(within(withdrawOfferDialog).getByRole("button", { name: "Withdraw offer" }));
    expect(await findNotice("Offer withdrawn.")).toBeInTheDocument();

    // Switch to David Okafor (offer stage, sent offer): Hire only shows after offer is accepted
    fireEvent.click(screen.getByRole("button", { name: "Back to applicants" }));
    const appList = await screen.findByRole("list", { name: "Applicants" });
    const davidRow = within(appList).getByText("David Okafor").closest("li")!;
    fireEvent.click(within(davidRow).getByRole("button", { name: "View applicant" }));
    await screen.findByRole("heading", { level: 2, name: "David Okafor" });

    const davidOffers = await screen.findByRole("list", { name: "Offers" });
    expect(screen.queryByRole("button", { name: "Hire" })).not.toBeInTheDocument();

    fireEvent.click(within(davidOffers).getByRole("button", { name: "Record accepted" }));
    expect(await findNotice("Offer response recorded as accepted.")).toBeInTheDocument();
    const hireBtn = await screen.findByRole("button", { name: "Hire" });
    fireEvent.click(hireBtn);

    expect(await findNotice("Applicant stage updated.")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByRole("button", { name: "Hire" })).not.toBeInTheDocument(),
      { timeout: 5000 },
    );
  });

  it("accepts a pending AI suggestion without changing the applicant stage", async () => {
    await openApplicant("Samir Kapoor");

    const suggestions = await screen.findByRole("list", { name: "CV screening suggestions" });
    expect(within(suggestions).getByText("AI suggestion — a person decides")).toBeInTheDocument();

    fireEvent.click(within(suggestions).getByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("dialog", { name: "Accept AI suggestion" });
    expect(within(dialog).getByText(/The applicant's stage does not change/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept" }));

    const status = await findNotice(
      "AI suggestion accepted. The applicant's stage did not change.",
    );
    expect(status.textContent).not.toContain("Samir");
    expect(status.textContent).not.toContain("Partial");

    expect(await within(suggestions).findByText("Accepted")).toBeInTheDocument();
    expect(within(suggestions).getByText("AI suggestion — a person decides")).toBeInTheDocument();
    expect(within(suggestions).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(within(suggestions).queryByRole("button", { name: "Override" })).not.toBeInTheDocument();
    // Applicant stage remains Screening
    expect(screen.getByRole("button", { name: "Move to Interview" })).toBeInTheDocument();
  });

  it("hides controls when m47.recruitment.manage or m47.screening.decide is absent", async () => {
    stripRiversidePermission("m47.recruitment.manage");
    const first = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Recruitment" }));
    const jobList = await screen.findByRole("list", { name: "Job posts" });
    expect(within(jobList).queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(
      within(jobList).queryByRole("button", { name: "Close job post" }),
    ).not.toBeInTheDocument();

    const teacherRow = within(jobList).getByText("Subject Teacher — Secondary").closest("li")!;
    fireEvent.click(within(teacherRow).getByRole("button", { name: "View applicants" }));
    const appList = await screen.findByRole("list", { name: "Applicants" });
    fireEvent.click(
      within(within(appList).getByText("Samir Kapoor").closest("li")!).getByRole("button", {
        name: "View applicant",
      }),
    );
    await screen.findByRole("heading", { level: 2, name: "Samir Kapoor" });
    expect(screen.queryByRole("button", { name: "Move to Interview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    // Still holds m47.screening.decide
    expect(await screen.findByRole("button", { name: "Accept" })).toBeInTheDocument();
    first.unmount();

    // Now remove m47.screening.decide as well
    stripRiversidePermission("m47.screening.decide");
    await openApplicant("Samir Kapoor");
    const suggestions = await screen.findByRole("list", { name: "CV screening suggestions" });
    expect(within(suggestions).getByText("Pending")).toBeInTheDocument();
    expect(within(suggestions).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(within(suggestions).queryByRole("button", { name: "Override" })).not.toBeInTheDocument();
  });

  it("disables controls offline with Connect to make changes and maps 409 conflicts", async () => {
    await openApplicant("Samir Kapoor");
    const moveBtn = await screen.findByRole("button", { name: "Move to Interview" });
    const acceptBtn = await screen.findByRole("button", { name: "Accept" });

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      await waitFor(() => expect(moveBtn).toBeDisabled(), { timeout: 5000 });
      expect(acceptBtn).toBeDisabled();
      expect(screen.getAllByText("Connect to make changes").length).toBeGreaterThanOrEqual(2);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }

    await waitFor(() => expect(moveBtn).toBeEnabled(), { timeout: 5000 });

    // Force a 409 conflict by changing Samir's stage in mockDb before clicking
    const idx = mockDb.applicants.findIndex((row) => row.fullName === "Samir Kapoor");
    mockDb.applicants[idx] = { ...mockDb.applicants[idx]!, stage: "hired" };

    fireEvent.click(moveBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This applicant's stage cannot be changed that way. Refresh and check the current stage.",
    );
  });
});
