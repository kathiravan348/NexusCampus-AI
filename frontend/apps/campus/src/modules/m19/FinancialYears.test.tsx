import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const mine = <T extends { readonly tenantId: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.tenantId === TENANT.littleSteps);
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const dialog = async (name: string | RegExp) => within(await screen.findByRole("dialog", { name }));
type Scope = Pick<typeof screen, "getByRole">;
const click = (scope: Scope, name: string | RegExp) =>
  fireEvent.click(scope.getByRole("button", { name }));

async function open(tab: string) {
  renderApp("/accounting", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
  await show(tab);
}
async function show(tab: string) {
  const found = await screen.findByRole("tab", { name: tab });
  fireEvent.mouseDown(found);
  fireEvent.click(found);
}

it("adds an account, two years and opening balances, then closes the first year", async () => {
  await open("Accounts");
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
  const account = await dialog("Add account");
  click(account, "Save");
  expect(await account.findAllByText("This field is required")).toHaveLength(2);
  type(account.getByLabelText(/^Account code/), "3010");
  type(account.getByLabelText(/^Name/), "Reserves");
  type(account.getByLabelText(/^Type/), "equity");
  click(account, "Save");
  await screen.findByText(/3010 — Reserves/);

  await show("Financial years");
  for (const [name, from, to] of [
    ["FY 26", "2026-04-01", "2026-10-31"],
    ["FY 27", "2026-11-01", "2027-10-31"],
  ] as const) {
    fireEvent.click(await screen.findByRole("button", { name: "Add financial year" }));
    const year = await dialog("Add financial year");
    type(year.getByLabelText(/^Name/), name);
    type(year.getByLabelText(/^First day/), from);
    type(year.getByLabelText(/^Last day/), to);
    click(year, "Save");
    await screen.findByText(name);
  }
  const card = () => within(screen.getByText("FY 26").closest("li")!);
  click(card(), "Opening balances");
  const opening = await dialog("Opening balances for FY 26");
  await waitFor(() => expect(opening.getByLabelText(/^Currency/)).toHaveValue("INR"));
  const row = (name: RegExp) => within(opening.getByRole("group", { name }));
  type(row(/Cash and Bank/).getByLabelText(/^Debit/), "1000.50");
  expect(opening.getByRole("button", { name: "Save" })).toBeDisabled();
  type(row(/Reserves/).getByLabelText(/^Credit/), "1000.50");
  click(opening, "Save");
  await screen.findByText("Opening balances: INR");

  click(card(), "Close year");
  const closing = await dialog("Close FY 26");
  await closing.findByText("3 entries in this year");
  expect(closing.getByRole("button", { name: "Close year" })).toBeDisabled();
  const reserves = mine(mockDb.ledgerAccounts).find((item) => item.code === "3010")!;
  type(closing.getByLabelText(/^Account for the result/), reserves.id);
  click(closing, "Close year");
  await waitFor(() => expect(card().getByText("Closed")).toBeInTheDocument());
  expect(card().queryByRole("button", { name: "Close year" })).not.toBeInTheDocument();
  expect(mine(mockDb.journalEntries)[0]).toMatchObject({ reference: "OPENING FY 27" });
});
