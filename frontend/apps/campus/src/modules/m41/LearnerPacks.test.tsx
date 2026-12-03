import { LEARNER, mockDb, SESSION_PACK, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LearnerPacks } from "./LearnerPacks";

function renderPacks(role: string) {
  signInAs(persona(TENANT.harmony, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LearnerPacks />
    </AppProviders>,
  );
}

async function choose(form: HTMLElement, label: string, value: string) {
  const select = within(form).getByLabelText(label);
  await waitFor(() =>
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toContain(value),
  );
  fireEvent.change(select, { target: { value } });
}

const purchasesOf = (learnerId: string, packId: string) =>
  mockDb.packPurchases.filter((row) => row.learnerId === learnerId && row.packId === packId);

describe("LearnerPacks", () => {
  it("shows shared AI feedback with its focus points and a refunded pack", async () => {
    const shared = mockDb.practiceFeedback.find((row) => row.status === "shared")!;
    const refunded = mockDb.packPurchases.find((row) => row.status === "refunded")!;
    renderPacks("teacher");
    const picker = await screen.findByLabelText("Learner");
    fireEvent.change(picker, { target: { value: shared.learnerId } });
    expect(await screen.findByText(shared.feedback)).toBeInTheDocument();
    expect(screen.getByText("AI feedback")).toBeInTheDocument();
    expect(screen.getByText(shared.focusPoints[0]!)).toBeInTheDocument();
    expect(screen.getByText("Distinction")).toBeInTheDocument();
    expect(screen.getByText("Result pending")).toBeInTheDocument();
    expect(screen.getAllByText("Institution exam", { exact: false })).toHaveLength(2);

    fireEvent.change(picker, { target: { value: refunded.learnerId } });
    expect(await screen.findByText("Refunded")).toBeInTheDocument();
    expect(screen.getByText("0 of 4 sessions used")).toBeInTheDocument();
    expect(screen.getByText("No level exams.")).toBeInTheDocument();
    expect(screen.getByText("No practice feedback.")).toBeInTheDocument();
  });
  it("records a free trial once and refuses a second trial with a fixed text", async () => {
    renderPacks("admin");
    const form = await screen.findByRole("form", { name: "Record a pack" });
    await choose(form, "Learner", LEARNER.hmRachel);
    await choose(form, "Pack", SESSION_PACK.hmTrial);
    expect(within(form).queryByLabelText("Fee invoice")).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole("button", { name: "Record pack" }));
    expect(await within(form).findByText("The pack is recorded.")).toBeInTheDocument();
    expect(purchasesOf(LEARNER.hmRachel, SESSION_PACK.hmTrial)).toHaveLength(1);

    await choose(form, "Pack", SESSION_PACK.hmTrial);
    fireEvent.click(within(form).getByRole("button", { name: "Record pack" }));
    expect(
      await within(form).findByText(
        "This pack cannot be recorded for this learner (not on sale, or a second trial).",
      ),
    ).toBeInTheDocument();
    expect(purchasesOf(LEARNER.hmRachel, SESSION_PACK.hmTrial)).toHaveLength(1);
  });

  it("records a paid pack against the learner's own unused invoice", async () => {
    const base = mockDb.feeInvoices.find((row) => row.tenantId === TENANT.harmony)!;
    mockDb.feeInvoices.push({
      ...base,
      id: "inv-hm-pack",
      invoiceNumber: "HM-PACK-1",
      learnerId: LEARNER.hmEthan,
      currency: "SGD",
      paid: 0,
      status: "issued",
    });
    renderPacks("admin");
    const form = await screen.findByRole("form", { name: "Record a pack" });
    await choose(form, "Learner", LEARNER.hmEthan);
    await choose(form, "Pack", SESSION_PACK.hmStudio);
    fireEvent.click(within(form).getByRole("button", { name: "Record pack" }));
    expect(
      await within(form).findByText("Choose a learner, a pack and, for a paid pack, its invoice."),
    ).toBeInTheDocument();
    await choose(form, "Fee invoice", "inv-hm-pack");
    fireEvent.click(within(form).getByRole("button", { name: "Record pack" }));
    expect(await within(form).findByText("The pack is recorded.")).toBeInTheDocument();
    expect(purchasesOf(LEARNER.hmEthan, SESSION_PACK.hmStudio).at(-1)).toMatchObject({
      feeInvoiceId: "inv-hm-pack",
      status: "active",
    });
  });

  it("shows a teacher no write controls", async () => {
    renderPacks("teacher");
    expect(await screen.findByLabelText("Learner")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Record a pack" })).not.toBeInTheDocument();
  });
});
