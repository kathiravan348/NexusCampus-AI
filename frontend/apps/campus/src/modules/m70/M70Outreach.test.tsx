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

async function openTab(name: string) {
  renderApp("/campus/alumni", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
}

describe("M70 appeals and refund entries", () => {
  it("sends an approved appeal and shows how many people it reached", async () => {
    await openTab("AI outreach");
    const title = await screen.findByText("Support library renewal", {}, T);
    const card = within(title.closest("li")!);
    expect(card.queryByRole("button", { name: "Send appeal" })).not.toBeInTheDocument();
    fireEvent.click(card.getByRole("button", { name: "Accept" }));
    const accept = within(await screen.findByRole("dialog", { name: "Accept" }, T));
    fireEvent.click(accept.getByRole("button", { name: "Confirm" }));

    fireEvent.click(await card.findByRole("button", { name: "Send appeal" }, T));
    const send = within(await screen.findByRole("dialog", { name: "Send appeal" }, T));
    expect(send.getByText(/It cannot be called back/)).toBeVisible();
    expect(await send.findByRole("option", { name: "Previous donors" }, T)).toBeInTheDocument();
    expect(send.queryByRole("option", { name: "Recent graduates" })).not.toBeInTheDocument();
    fireEvent.click(send.getByRole("button", { name: "Send appeal" }));

    expect(await card.findByText("1 of 1 people reached", {}, T)).toBeVisible();
    expect(card.getByText(/1 alumnus agreed to be contacted but is not linked/)).toBeVisible();
    expect(card.queryByRole("button", { name: "Send appeal" })).not.toBeInTheDocument();
  });

  it("says why an approved draft of a campaign that is not live cannot be sent", async () => {
    await openTab("AI outreach");
    const hint = await screen.findByText(
      "You can send this appeal once its campaign is live.",
      {},
      T,
    );
    expect(hint.closest("li")).toHaveTextContent("Learning resources appeal");
  });

  it("posts a refund to the ledger once, after both accounts are chosen", async () => {
    await openTab("Donations");
    fireEvent.click(await screen.findByRole("button", { name: "Post refund to ledger" }, T));
    const form = within(await screen.findByRole("dialog", { name: "Post refund to ledger" }, T));
    const booked = await form.findByLabelText("Account the gift was booked to", {}, T);
    fireEvent.click(form.getByRole("button", { name: "Post refund to ledger" }));
    expect(await form.findAllByText("Enter a valid value", {}, T)).toHaveLength(2);
    const pick = (field: HTMLElement) =>
      fireEvent.change(field, {
        target: { value: within(field).getAllByRole<HTMLOptionElement>("option")[1]!.value },
      });
    pick(booked);
    pick(form.getByLabelText("Account the refund was paid from"));
    fireEvent.click(form.getByRole("button", { name: "Post refund to ledger" }));
    expect(await screen.findByText("Refund is in the ledger", {}, T)).toBeVisible();
    await waitFor(
      () =>
        expect(
          screen.queryByRole("button", { name: "Post refund to ledger" }),
        ).not.toBeInTheDocument(),
      T,
    );
  });
});
