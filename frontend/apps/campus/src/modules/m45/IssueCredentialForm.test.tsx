import { apiError, CREDENTIAL_TEMPLATE, LEARNER, mockDb, PORTFOLIO, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { IssueCredentialForm } from "./IssueCredentialForm";

/** Riverside's plan has no M91; tests that pick M91 portfolio evidence switch it on. */
function enableRiversideM91() {
  mockDb.entitlements.push({
    tenantId: TENANT.riverside,
    moduleId: "M91",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

function renderForm(onOpenChange = vi.fn()) {
  signInAs(persona(TENANT.riverside, "admin"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <IssueCredentialForm open onOpenChange={onOpenChange} />
    </AppProviders>,
  );
}

describe("IssueCredentialForm", () => {
  it("lists only active templates, validates required picks, and issues with two evidence entries", async () => {
    enableRiversideM91();
    const before = mockDb.issuedCredentials.length;
    renderForm();
    const dialog = await screen.findByRole("dialog");
    const templateSelect = await within(dialog).findByLabelText(/Template/);
    const learnerSelect = within(dialog).getByLabelText(/Learner/);

    const optionTexts = within(templateSelect)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(optionTexts).toContain("Fractions Explorer Badge");
    expect(optionTexts).not.toContain("Science Lab Safety Certificate");

    fireEvent.click(within(dialog).getByRole("button", { name: "Issue credential" }));
    expect(await within(dialog).findByText("Choose an active template.")).toBeInTheDocument();
    expect(within(dialog).getByText("Choose a learner.")).toBeInTheDocument();
    expect(mockDb.issuedCredentials).toHaveLength(before);

    fireEvent.change(templateSelect, { target: { value: CREDENTIAL_TEMPLATE.rvFracBadge } });
    fireEvent.change(learnerSelect, { target: { value: LEARNER.rvMia } });
    expect(within(dialog).getByText("0 of 10 selected")).toBeInTheDocument();

    const boxes = await within(dialog).findAllByRole("checkbox");
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    expect(within(dialog).getByText("2 of 10 selected")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Issue credential" }));
    expect(await within(dialog).findByText("Credential issued.")).toBeInTheDocument();
    expect(within(dialog).getByText(/^Verification code [A-Z0-9]+$/)).toBeInTheDocument();
    expect(mockDb.issuedCredentials).toHaveLength(before + 1);
    expect(mockDb.issuedCredentials.at(-1)!.evidenceEntryIds).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole("button", { name: "Issue another" }));
    expect(await within(dialog).findByLabelText(/Template/)).toHaveValue("");
  });

  it("caps portfolio evidence selection at ten entries", async () => {
    enableRiversideM91();
    const base = mockDb.portfolioEntries.find((row) => row.portfolioId === PORTFOLIO.rvMia)!;
    for (let i = 1; i <= 9; i += 1) {
      mockDb.portfolioEntries.push({ ...base, id: `pfe-rv-extra-${i}` });
    }
    renderForm();
    const dialog = await screen.findByRole("dialog");
    const learner = await within(dialog).findByLabelText<HTMLSelectElement>(/Learner/);
    await waitFor(() => expect(learner.options.length).toBeGreaterThan(1));
    fireEvent.change(learner, { target: { value: LEARNER.rvMia } });
    const boxes = await within(dialog).findAllByRole("checkbox");
    expect(boxes.length).toBeGreaterThanOrEqual(11);
    for (let i = 0; i < 10; i += 1) fireEvent.click(boxes[i]!);

    expect(within(dialog).getByText("10 of 10 selected")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Maximum of 10 evidence entries selected."),
    ).toBeInTheDocument();
    expect(boxes[10]!).toBeDisabled();
  });

  it.each([
    [409, "conflict", "This template is not active or the evidence is not this learner's."],
    [403, "forbidden", "You are not allowed to make this change."],
    [404, "not_found", "This record could not be found. Refresh and try again."],
    [422, "invalid_request", "Check the details and try again."],
  ] as const)("maps HTTP %i to a fixed message", async (status, code, message) => {
    server.use(http.post("*/api/v1/issued-credentials", () => apiError(status, code)));
    renderForm();
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText(/Template/), {
      target: { value: CREDENTIAL_TEMPLATE.rvFracBadge },
    });
    fireEvent.change(within(dialog).getByLabelText(/Learner/), {
      target: { value: LEARNER.rvOliver },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue credential" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
  });

  it("disables submit offline with Connect to save and sends nothing", async () => {
    const sent = vi.fn();
    server.use(
      http.post("*/api/v1/issued-credentials", () => {
        sent();
        return apiError(500, "internal");
      }),
    );
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderForm();
      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByLabelText(/Template/);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(within(dialog).getByText("Connect to save")).toBeInTheDocument();
      const submit = within(dialog).getByRole("button", { name: "Issue credential" });
      expect(submit).toBeDisabled();
      fireEvent.click(submit);
      await waitFor(() => expect(sent).not.toHaveBeenCalled());
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
