import { TENANT, mockDb } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
import { minorToMajor, percentToBasisPoints } from "./feeForm";

async function openPlans() {
  renderApp("/fees", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  const tab = await screen.findByRole("tab", { name: "Plans & refunds" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await screen.findByText("Annual Standard Fee Plan");
}

async function openDialog(button: string | RegExp, title: string) {
  const opener = await screen.findByRole("button", { name: button });
  await waitFor(() => expect(opener).toBeEnabled());
  fireEvent.click(opener);
  return within(await screen.findByRole("dialog", { name: title }));
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const mine = <T extends { readonly tenantId: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.tenantId === TENANT.riverside);

describe("fee setup (M18, NEX-806)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("reads and writes money and percentages without rounding", () => {
    expect(minorToMajor(5, "GBP")).toBe("0.05");
    expect(minorToMajor(240_050, "INR")).toBe("2400.50");
    expect(minorToMajor(500, "JPY")).toBe("500");
    expect(percentToBasisPoints("33.3")).toBe(3330);
    expect(percentToBasisPoints("1.005")).toBeNaN();
  });

  it("adds a fee head, and refuses a code that is taken", async () => {
    await openPlans();
    const dialog = await openDialog("Add fee head", "Add fee head");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect((await dialog.findAllByText("This field is required")).length).toBe(2);
    type(dialog.getByRole("textbox", { name: /^Name/ }), "Exam fee");
    type(dialog.getByRole("textbox", { name: /^Code/ }), "tuition");
    type(dialog.getByRole("textbox", { name: /^Tax rate/ }), "17.5");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("This code already exists in the institution."),
    ).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Code/ }), "EXAM");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Exam fee")).toBeInTheDocument();
    expect(mockDb.feeHeads.find((row) => row.code === "EXAM")).toMatchObject({
      taxRateBasisPoints: 1750,
      tenantId: TENANT.riverside,
    });
  });

  it("changes a plan, with shares that make 100%", async () => {
    await openPlans();
    const dialog = await openDialog("Edit Annual Standard Fee Plan", "Edit fee plan");
    expect(dialog.getByText("Plan total: £2,800.00")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Add instalment" }));
    const third = dialog.getAllByLabelText(/^Due date/)[2]!;
    type(third, "2026-12-10");
    type(dialog.getAllByRole("textbox", { name: /^Share/ })[2]!, "20");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText("The shares must make exactly 100%.")).toBeInTheDocument();
    type(dialog.getAllByRole("textbox", { name: /^Share/ })[1]!, "30");
    expect(
      await dialog.findByText("Each due date must be later than the one before."),
    ).toBeInTheDocument();
    type(third, "2027-03-10");
    await waitFor(() => expect(dialog.getByLabelText(/^Academic year/)).not.toHaveValue(""));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await closed();
    const plan = mine(mockDb.feePlans)[0]!;
    expect(plan.instalments.map((row) => row.sharePercentBasisPoints)).toEqual([5000, 3000, 2000]);
    expect(plan.lines.map((row) => row.amount)).toEqual([240_000, 40_000]);
  });

  it("gives a concession without showing its reason, and ends it", async () => {
    await openPlans();
    const reason = "Family hardship words";
    const dialog = await openDialog("Give concession", "Give concession");
    const learner = mine(mockDb.learners)[1]!;
    await waitFor(() =>
      expect(dialog.getByLabelText(/^Learner/).querySelectorAll("option").length).toBeGreaterThan(
        1,
      ),
    );
    type(dialog.getByLabelText(/^Learner/), learner.id);
    type(dialog.getByLabelText(/^Type/), "other");
    type(dialog.getByLabelText(/^Counted as/), "fixed");
    type(dialog.getByRole("textbox", { name: /^Amount/ }), "2800.01");
    type(dialog.getByRole("textbox", { name: /^Reason/ }), reason);
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("This is more than the plan total of £2,800.00."),
    ).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Amount/ }), "150.50");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await closed();
    expect(await screen.findByText("£150.50")).toBeInTheDocument();
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
    const row = () => mockDb.concessions.find((entry) => entry.reason === reason)!;
    expect(row()).toMatchObject({ learnerId: learner.id, value: 15_050, validTo: null });

    const item = screen.getByText("£150.50").closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: /^End concession/ }));
    const end = within(await screen.findByRole("dialog", { name: "End concession" }));
    const last = end.getByLabelText(/^Last day/);
    type(last, "2020-01-01");
    fireEvent.click(end.getByRole("button", { name: "End concession" }));
    expect(await end.findByText(/^Choose a day from the first day/)).toBeInTheDocument();
    type(last, row().validFrom);
    fireEvent.click(end.getByRole("button", { name: "End concession" }));
    await closed();
    expect(row().validTo).toBe(row().validFrom);
  });

  it("keeps setup closed while offline", async () => {
    await openPlans();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    for (const name of ["Add fee head", "Add fee plan", "Give concession"]) {
      expect(await screen.findByRole("button", { name })).toBeDisabled();
    }
  });
});
