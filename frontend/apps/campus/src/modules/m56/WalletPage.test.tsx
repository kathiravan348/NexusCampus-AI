import { CAMPUS_CARD, mockDb, TENANT, TOP_UP, WALLET } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/wallet";
const title = "Campus card & wallet";
const T = { timeout: 5000 } as const;

const M56_PATHS = [
  "/wallets",
  "/campus-cards",
  "/access-taps",
  "/entries",
  "/top-ups",
  "/spending-limit",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function learnerNameForProfile(roleProfileId: string): string {
  const learner = mockDb.learners.find((l) => l.roleProfileId === roleProfileId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

describe("WalletPage (M56)", () => {
  it("shows three tabs for Northbridge admin, formatted balances, ledger newest first with signed amounts, spending limit or none set, masked cards, and denied access tap", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Wallets", "Cards", "Access taps"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
    const jordanWallet = mockDb.wallets.find((w) => w.id === WALLET.nbJordan)!;
    const sofiaWallet = mockDb.wallets.find((w) => w.id === WALLET.nbSofia)!;
    const jordanName = learnerNameForProfile(jordanWallet.holderRefId);
    const sofiaName = learnerNameForProfile(sofiaWallet.holderRefId);

    const jordanCard = (
      await within(walletList).findByRole("button", { name: jordanName }, T)
    ).closest("li")!;
    expect(jordanCard).toHaveTextContent("$57.00");
    expect(jordanCard).toHaveTextContent("Active");

    const sofiaCard = within(walletList).getByRole("button", { name: sofiaName }).closest("li")!;
    expect(sofiaCard).toHaveTextContent("$15.00");
    expect(sofiaCard).toHaveTextContent("Low balance");
    expect(
      await within(walletList).findByRole("button", { name: "Robert Hayes" }, T),
    ).toBeVisible();

    // Choosing Jordan's wallet loads ledger newest first with signed amounts and spending limit.
    expect(screen.queryByRole("list", { name: "Ledger" })).not.toBeInTheDocument();
    fireEvent.click(within(walletList).getByRole("button", { name: jordanName }));

    const ledger = await screen.findByRole("list", { name: "Ledger" }, T);
    const entryRows = within(ledger).getAllByRole("listitem");
    expect(entryRows).toHaveLength(4);
    expect(entryRows[0]).toHaveTextContent("Refund");
    expect(entryRows[0]).toHaveTextContent("+$2.50 (Credit)");
    expect(entryRows[0]).toHaveTextContent("Canteen");
    expect(entryRows[1]).toHaveTextContent("Purchase");
    expect(entryRows[1]).toHaveTextContent("−$14.00 (Debit)");
    expect(entryRows[1]).toHaveTextContent("Store");
    expect(entryRows[3]).toHaveTextContent("Top-up");
    expect(entryRows[3]).toHaveTextContent("+$75.00 (Credit)");

    expect(await screen.findByText("Daily limit: $20.00", {}, T)).toBeVisible();
    expect(screen.getByText("Weekly limit: $60.00")).toBeVisible();

    // Choosing Sofia's wallet shows "No spending limit set" on 404.
    fireEvent.click(within(walletList).getByRole("button", { name: sofiaName }));
    expect(await screen.findByText("No spending limit set", {}, T)).toBeVisible();

    // Cards tab shows "Card ending …" only, with form and status badges.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
    const cardList = await screen.findByRole("list", { name: "Cards" }, T);
    const jordanCampusCard = mockDb.campusCards.find((c) => c.id === CAMPUS_CARD.nbJordan)!;
    expect(
      await within(cardList).findByText(`Card ending ${jordanCampusCard.cardNumberLast4}`, {}, T),
    ).toBeVisible();
    expect(within(cardList).getByText("Virtual")).toBeVisible();
    expect(within(cardList).getByText("Expired")).toBeVisible();

    // Access taps tab shows card last 4, reader id and denied reason.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Access taps" }));
    const tapList = await screen.findByRole("list", { name: "Access taps" }, T);
    expect(await within(tapList).findByText("Card ending 1302", {}, T)).toBeVisible();
    expect(within(tapList).getByText("Reader: rdr-nb-library")).toBeVisible();
    expect(within(tapList).getByText("Denied")).toBeVisible();
    expect(within(tapList).getByText("Not permitted")).toBeVisible();

    // No write controls anywhere on the screen.
    expect(
      screen.queryByRole("button", { name: /top up|freeze|block|lost|adjust|refund|save|edit/i }),
    ).not.toBeInTheDocument();
  });

  it("shows closed wallet badge, reversal row, top-ups without provider reference, and null daily limit for Riverside admin", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
    const miaWallet = mockDb.wallets.find((w) => w.id === WALLET.rvMia)!;
    const oliverWallet = mockDb.wallets.find((w) => w.id === WALLET.rvOliver)!;
    const miaName = learnerNameForProfile(miaWallet.holderRefId);
    const oliverName = learnerNameForProfile(oliverWallet.holderRefId);

    const miaCard = (await within(walletList).findByRole("button", { name: miaName }, T)).closest(
      "li",
    )!;
    expect(miaCard).toHaveTextContent("Closed");

    fireEvent.click(within(walletList).getByRole("button", { name: miaName }));
    const ledger = await screen.findByRole("list", { name: "Ledger" }, T);
    expect(await within(ledger).findByText("Reverses an earlier entry", {}, T)).toBeVisible();

    const topUps = await screen.findByRole("list", { name: "Top-ups" }, T);
    const miaTopUp = mockDb.topUps.find((item) => item.id === TOP_UP.rvMia)!;
    expect(await within(topUps).findByText("Refunded", {}, T)).toBeVisible();
    expect(within(topUps).getByText(`Provider: ${miaTopUp.provider}`)).toBeVisible();
    expect(screen.queryByText(miaTopUp.providerReference)).not.toBeInTheDocument();

    fireEvent.click(within(walletList).getByRole("button", { name: oliverName }));
    expect(await screen.findByText("Daily limit: No limit", {}, T)).toBeVisible();
    expect(screen.getByText("Weekly limit: £35.00")).toBeVisible();
  });

  it("shows only Wallets and Cards for a guardian, scoped to their children, and requests no /access-taps", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Wallets" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Cards" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Access taps" })).not.toBeInTheDocument();

      const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
      const rows = within(walletList).getAllByRole("listitem");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveTextContent("$15.00");
      expect(within(walletList).queryByText("$57.00")).not.toBeInTheDocument();
      expect(within(walletList).queryByText("$40.00")).not.toBeInTheDocument();
      expect(requested(fetch.mock.calls, "/access-taps")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows only their own wallet for a learner", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
    const rows = within(walletList).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("$57.00");
    expect(screen.queryByRole("tab", { name: "Access taps" })).not.toBeInTheDocument();
  });

  it("requests only /wallets on open, /campus-cards and /access-taps only when their tabs open, and detail endpoints only after choosing a wallet", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByRole("list", { name: "Wallets" }, T);
      expect(requested(fetch.mock.calls, "/wallets")).toBe(true);
      expect(requested(fetch.mock.calls, "/campus-cards")).toBe(false);
      expect(requested(fetch.mock.calls, "/access-taps")).toBe(false);
      expect(requested(fetch.mock.calls, "/entries")).toBe(false);
      expect(requested(fetch.mock.calls, "/top-ups")).toBe(false);
      expect(requested(fetch.mock.calls, "/spending-limit")).toBe(false);

      fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]!);
      await waitFor(() => {
        expect(requested(fetch.mock.calls, "/entries")).toBe(true);
        expect(requested(fetch.mock.calls, "/top-ups")).toBe(true);
        expect(requested(fetch.mock.calls, "/spending-limit")).toBe(true);
      }, T);
      expect(requested(fetch.mock.calls, "/campus-cards")).toBe(false);
      expect(requested(fetch.mock.calls, "/access-taps")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/campus-cards")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/access-taps")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Access taps" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/access-taps")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a teacher no menu entry, No access on the route and requests no M56 path", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M56_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
