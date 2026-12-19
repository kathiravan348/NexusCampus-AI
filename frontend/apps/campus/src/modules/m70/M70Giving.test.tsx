import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 };
afterEach(() => resetMockDb());
beforeAll(async () => {
  await MODULES.find((m) => m.moduleId === "M70")?.load();
}, 20000);

async function open(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }, T));
  return within(await screen.findByRole("dialog", { name }, T));
}
function change(scope: ReturnType<typeof within>, name: string, value: string) {
  fireEvent.change(scope.getByLabelText(name), { target: { value } });
}

describe("M70 giving writes", () => {
  it("adds a fund and campaign, records a cash gift and confirms its refund", async () => {
    renderApp("/campus/alumni", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Fundraising" }, T));
    const fund = await open("Add fund");
    change(fund, "Name", "Test fund");
    change(fund, "Purpose", "Learning");
    change(fund, "Currency code", "GBP");
    fireEvent.click(fund.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Test fund", {}, T)).toBeVisible();
    const campaign = await open("Add campaign");
    change(campaign, "Title", "Test campaign");
    change(campaign, "Currency code", "GBP");
    const fundOption = campaign.getByRole<HTMLOptionElement>("option", { name: "Test fund" });
    change(campaign, "Fund", fundOption.value);
    change(campaign, "Goal (major units)", "123.45");
    change(campaign, "Start date", "2027-01-01");
    change(campaign, "End date", "2027-12-31");
    fireEvent.click(campaign.getByRole("button", { name: "Save" }));
    const card = within((await screen.findByText("Test campaign", {}, T)).closest("li")!);
    expect(card.getByText(/123\.45/)).toBeVisible();
    fireEvent.click(card.getByRole("button", { name: "Make live" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Make live" }, T)).getByRole("button", {
        name: "Confirm",
      }),
    );
    expect(await card.findByText("Live", {}, T)).toBeVisible();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Donations" }, T));
    const gift = await open("Record gift");
    expect(gift.queryByRole("option", { name: "Online" })).not.toBeInTheDocument();
    change(gift, "Donor name", "Test donor");
    const campaignOption = await gift.findByRole<HTMLOptionElement>(
      "option",
      { name: "Test campaign" },
      T,
    );
    change(gift, "Campaign", campaignOption.value);
    change(gift, "Currency code", "GBP");
    change(gift, "Amount (major units)", "12.34");
    change(gift, "Received date", "2025-01-01");
    fireEvent.click(gift.getByRole("button", { name: "Save" }));
    const giftCard = within((await screen.findByText("Test donor", {}, T)).closest("li")!);
    expect(giftCard.getByText(/12\.34/)).toBeVisible();
    fireEvent.click(giftCard.getByRole("button", { name: "Refund" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Refund" }, T)).getByRole("button", {
        name: "Confirm",
      }),
    );
    expect(await giftCard.findByText(/Refunded /, {}, T)).toBeVisible();
    await waitFor(
      () => expect(giftCard.queryByRole("button", { name: "Refund" })).not.toBeInTheDocument(),
      T,
    );
    for (const region of screen.getAllByRole("status")) {
      expect(region).not.toHaveTextContent(/Test donor|12\.34/);
    }
  });

  it.each([
    { action: "Accept", status: "Accepted" },
    { action: "Dismiss", status: "Dismissed" },
  ])("records the human segment decision $action", async ({ action, status }) => {
    renderApp("/campus/alumni", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "AI outreach" }, T));
    const segments = within(await screen.findByRole("list", { name: "Donor segments" }, T));
    const control = (await segments.findAllByRole("button", { name: action }, T))[0]!;
    const card = within(control.closest("li")!);
    fireEvent.click(control);
    const form = within(await screen.findByRole("dialog", { name: action }, T));
    expect(form.getByText("Accepting sends nothing.")).toBeVisible();
    fireEvent.click(form.getByRole("button", { name: "Confirm" }));
    expect(await card.findByText(status, {}, T)).toBeVisible();
  });

  it("only accepts an edited draft after valid subject and body", async () => {
    renderApp("/campus/alumni", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "AI outreach" }, T));
    const form = await open("Edit and accept");
    const subject = (form.getByLabelText("Subject") as HTMLInputElement).value;
    const draftCard = within(screen.getByText(subject).closest("li")!);
    change(form, "Body", "");
    fireEvent.click(form.getByRole("button", { name: "Confirm" }));
    expect(await form.findByText("Enter a valid value", {}, T)).toBeVisible();
    change(form, "Body", "Updated draft");
    fireEvent.click(form.getByRole("button", { name: "Confirm" }));
    await waitFor(
      () =>
        expect(screen.queryByRole("dialog", { name: "Edit and accept" })).not.toBeInTheDocument(),
      T,
    );
    expect(await draftCard.findByText("Edited", {}, T)).toBeVisible();
    fireEvent.click(draftCard.getByRole("button", { name: "Show draft" }));
    expect(draftCard.getByText("Updated draft")).toBeVisible();
  });
});
