import { mockDb, TENANT, WALLET } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/wallet";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function learnerNameFor(walletId: string): string {
  const wallet = mockDb.wallets.find((w) => w.id === walletId)!;
  const learner = mockDb.learners.find((l) => l.roleProfileId === wallet.holderRefId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

describe("M56 writes (Campus card & wallet)", () => {
  it("lets a Northbridge guardian top up and set spending limits, and a guardian report a child's card lost", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const nbView = renderApp(route, {
        as: persona(TENANT.northbridge, "guardian"),
        modules: MODULES,
      });
      const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
      const childBtn = within(walletList).getAllByRole("button")[0]!;
      expect(childBtn.closest("li")).toHaveTextContent("$15.00");
      fireEvent.click(childBtn);

      // Top up child's wallet: balance rises, toast has no amount or provider reference.
      fireEvent.click(await screen.findByRole("button", { name: "Top up" }, T));
      const topUpDialog = await screen.findByRole("dialog", { name: "Top up wallet" }, T);
      fireEvent.change(within(topUpDialog).getByLabelText(/Amount/), {
        target: { value: "25.50" },
      });
      fireEvent.change(within(topUpDialog).getByLabelText(/Provider reference/), {
        target: { value: "REF-SECRET-991" },
      });
      fireEvent.click(within(topUpDialog).getByRole("button", { name: "Top up" }));

      const topUpToast = await screen.findByText("Wallet topped up", {}, T);
      expect(topUpToast.textContent).not.toContain("25.50");
      expect(topUpToast.textContent).not.toContain("REF-SECRET-991");
      await waitFor(
        () => expect(within(walletList).getAllByRole("listitem")[0]).toHaveTextContent("$40.50"),
        T,
      );

      // Spending limits: weekly below daily shows field error and sends nothing.
      fetchSpy.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Set spending limits" }));
      const limitDialog = await screen.findByRole("dialog", { name: "Set spending limits" }, T);
      fireEvent.change(within(limitDialog).getByLabelText(/Daily limit/), {
        target: { value: "30.00" },
      });
      fireEvent.change(within(limitDialog).getByLabelText(/Weekly limit/), {
        target: { value: "20.00" },
      });
      fireEvent.click(within(limitDialog).getByRole("button", { name: "Save limits" }));

      expect(
        await within(limitDialog).findByText(
          "Weekly limit must be at least the daily limit.",
          {},
          T,
        ),
      ).toBeVisible();
      const limitPuts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes("/spending-limit") && method === "PUT";
      });
      expect(limitPuts).toHaveLength(0);

      // Valid limits + blocked category save cleanly.
      fireEvent.change(within(limitDialog).getByLabelText(/Daily limit/), {
        target: { value: "15.00" },
      });
      fireEvent.change(within(limitDialog).getByLabelText(/Weekly limit/), {
        target: { value: "50.00" },
      });
      fireEvent.click(within(limitDialog).getByRole("checkbox", { name: "Events" }));
      fireEvent.click(within(limitDialog).getByRole("button", { name: "Save limits" }));

      const limitToast = await screen.findByText("Spending limits saved", {}, T);
      expect(limitToast.textContent).not.toContain("15");
      expect(await screen.findByText("Daily limit: $15.00", {}, T)).toBeVisible();
      expect(screen.getByText("Weekly limit: $50.00")).toBeVisible();
      nbView.unmount();

      // Guardian reports child's active card lost (Riverside guardian -> Oliver's active card 1201).
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Cards" }, T));
      const cardList = await screen.findByRole("list", { name: "Cards" }, T);
      const cardItem = (await within(cardList).findByText("Card ending 1201", {}, T)).closest(
        "li",
      )!;
      expect(
        within(cardItem).queryByRole("button", { name: "Block card" }),
      ).not.toBeInTheDocument();

      fireEvent.click(within(cardItem).getByRole("button", { name: "Report lost" }));
      const lostDialog = await screen.findByRole("dialog", { name: "Report card lost" }, T);
      fireEvent.click(within(lostDialog).getByRole("button", { name: "Report lost" }));

      const lostToast = await screen.findByText("Card reported lost", {}, T);
      expect(lostToast.textContent).not.toContain("1201");
      await waitFor(() => {
        const updated = within(cardList).getByText("Card ending 1201").closest("li")!;
        expect(updated).toHaveTextContent("Lost");
        expect(within(updated).queryByRole("button")).not.toBeInTheDocument();
      }, T);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows only Report lost to a learner and no top-up, limit or manager controls", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
    fireEvent.click(within(walletList).getAllByRole("button")[0]!);
    await screen.findByRole("list", { name: "Ledger" }, T);

    expect(screen.queryByRole("button", { name: "Top up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Set spending limits" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Freeze wallet" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add ledger entry" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
    const cardList = await screen.findByRole("list", { name: "Cards" }, T);
    const ownCard = (await within(cardList).findByText("Card ending 1301", {}, T)).closest("li")!;
    expect(within(ownCard).getByRole("button", { name: "Report lost" })).toBeVisible();
    expect(within(ownCard).queryByRole("button", { name: "Block card" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue card" })).not.toBeInTheDocument();
    expect(within(ownCard).queryByRole("button", { name: "Replace card" })).not.toBeInTheDocument();
  });

  it("lets a wallet manager open one wallet and bulk-open two, filters existing holders, shows 422 message, hides from reader-only, and disables offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const addedWallets: string[] = [];
    const savedLearnersLen = mockDb.learners.length;
    const savedPeopleLen = mockDb.people.length;
    const savedProfilesLen = mockDb.roleProfiles.length;
    const existingLearnerWallet = mockDb.wallets.find(
      (w) => w.tenantId === TENANT.northbridge && w.holderKind === "learner",
    )!;
    const existingHolderName = learnerNameFor(existingLearnerWallet.id);
    const currency = existingLearnerWallet.currency;

    // Seed three active Northbridge learners without wallets so single + bulk + 422 can all run deterministically.
    const makeLearner = (id: string, name: string) => {
      const personId = `per-${id}`;
      const rpId = `rp-${id}`;
      mockDb.people.push({
        ...mockDb.people.find((p) => p.tenantId === TENANT.northbridge)!,
        id: personId,
        legalName: name,
        preferredName: name,
      });
      mockDb.roleProfiles.push({
        ...mockDb.roleProfiles.find(
          (r) => r.tenantId === TENANT.northbridge && r.kind === "learner" && r.status === "active",
        )!,
        id: rpId,
        personId,
        status: "active",
      });
      mockDb.learners.push({
        ...mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!,
        id: `lrn-${id}`,
        personId,
        roleProfileId: rpId,
        learnerNumber: `TEST-${id.toUpperCase()}`,
      });
      return { rpId, name };
    };

    try {
      // Reader-only role sees no Open wallets button.
      const readerView = renderApp(route, {
        as: persona(TENANT.northbridge, "learner"),
        modules: MODULES,
      });
      await screen.findByRole("list", { name: "Wallets" }, T);
      expect(screen.queryByRole("button", { name: "Open wallets" })).not.toBeInTheDocument();
      readerView.unmount();

      const l1 = makeLearner("wopen1", "Zara One");
      const l2 = makeLearner("wopen2", "Yuri Two");
      const l3 = makeLearner("wopen3", "Xena Three");
      const l4 = makeLearner("wopen4", "Wade Four");

      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      const walletList = await screen.findByRole("list", { name: "Wallets" }, T);

      // Offline disables Open wallets button.
      const openBtn = await screen.findByRole("button", { name: "Open wallets" }, T);
      setOnline(online, false);
      expect(openBtn).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      setOnline(online, true);

      // Existing wallet holder is not listed in the dialog.
      fireEvent.click(openBtn);
      const dialog = await screen.findByRole("dialog", { name: "Open wallets" }, T);
      expect(await within(dialog).findByLabelText(l1.name, {}, T)).toBeVisible();
      expect(within(dialog).queryByLabelText(existingHolderName)).not.toBeInTheDocument();

      // One learner ticked -> POST /wallets, notice "1 wallet opened", wallet listed.
      fetchSpy.mockClear();
      fireEvent.click(within(dialog).getByLabelText(l1.name));
      const openOne = within(dialog).getByRole("button", { name: "Open" });
      await waitFor(() => expect(openOne).toBeEnabled(), T);
      fireEvent.click(openOne);
      expect(await screen.findByText("1 wallet opened", {}, T)).toBeVisible();
      await waitFor(() => expect(within(walletList).getByText(l1.name)).toBeVisible(), T);
      const created1 = mockDb.wallets.find(
        (w) => w.tenantId === TENANT.northbridge && w.holderRefId === l1.rpId,
      );
      if (created1) addedWallets.push(created1.id);
      const singlePosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/wallets") && method === "POST";
      });
      expect(singlePosts).toHaveLength(1);

      // Two learners ticked -> POST /wallets/bulk-open with both ids.
      fetchSpy.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Open wallets" }));
      const bulkDialog = await screen.findByRole("dialog", { name: "Open wallets" }, T);
      fireEvent.click(await within(bulkDialog).findByLabelText(l2.name, {}, T));
      fireEvent.click(within(bulkDialog).getByLabelText(l3.name));
      const openTwo = within(bulkDialog).getByRole("button", { name: "Open" });
      await waitFor(() => expect(openTwo).toBeEnabled(), T);
      fireEvent.click(openTwo);
      expect(await screen.findByText("2 wallets opened", {}, T)).toBeVisible();
      await waitFor(() => {
        expect(within(walletList).getByText(l2.name)).toBeVisible();
        expect(within(walletList).getByText(l3.name)).toBeVisible();
      }, T);
      for (const rpId of [l2.rpId, l3.rpId]) {
        const w = mockDb.wallets.find(
          (row) => row.tenantId === TENANT.northbridge && row.holderRefId === rpId,
        );
        if (w) addedWallets.push(w.id);
      }
      const bulkPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/wallets/bulk-open") && method === "POST";
      });
      expect(bulkPosts).toHaveLength(1);
      const bulkReq = bulkPosts[0]![0];
      const bulkBody =
        bulkReq instanceof Request
          ? await bulkReq.clone().json()
          : JSON.parse(String(bulkPosts[0]![1]?.body));
      expect(bulkBody).toEqual({
        holderKind: "learner",
        currency,
        holderRefIds: [l2.rpId, l3.rpId],
      });

      // Mock 422 (inactive profile) shows the invalid message.
      const rp4 = mockDb.roleProfiles.find((r) => r.id === l4.rpId)!;
      rp4.status = "inactive";
      fireEvent.click(screen.getByRole("button", { name: "Open wallets" }));
      const errDialog = await screen.findByRole("dialog", { name: "Open wallets" }, T);
      fireEvent.click(await within(errDialog).findByLabelText(l4.name, {}, T));
      const openLast = within(errDialog).getByRole("button", { name: "Open" });
      await waitFor(() => expect(openLast).toBeEnabled(), T);
      fireEvent.click(openLast);
      expect(
        await within(errDialog).findByText(
          "Someone chosen is not active any more — refresh and try again",
          {},
          T,
        ),
      ).toBeVisible();
    } finally {
      for (const id of addedWallets) {
        const idx = mockDb.wallets.findIndex((w) => w.id === id);
        if (idx >= 0) mockDb.wallets.splice(idx, 1);
      }
      mockDb.learners.length = savedLearnersLen;
      mockDb.roleProfiles.length = savedProfilesLen;
      mockDb.people.length = savedPeopleLen;
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets an admin freeze/unfreeze, refund, reverse an entry, block a lost card, queue offline taps once, and disables L1 buttons offline", async () => {
    const admin = persona(TENANT.northbridge, "admin");
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-test-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: admin, modules: MODULES, db });
      const walletList = await screen.findByRole("list", { name: "Wallets" }, T);
      const jordanName = learnerNameFor(WALLET.nbJordan);
      fireEvent.click(await within(walletList).findByRole("button", { name: jordanName }, T));
      const ledger = await screen.findByRole("list", { name: "Ledger" }, T);

      // Freeze then unfreeze wallet.
      fireEvent.click(screen.getByRole("button", { name: "Freeze wallet" }));
      const freezeDialog = await screen.findByRole("dialog", { name: "Freeze wallet" }, T);
      fireEvent.click(within(freezeDialog).getByRole("button", { name: "Freeze wallet" }));
      expect(await screen.findByText("Wallet frozen", {}, T)).toBeVisible();
      await waitFor(
        () => expect(screen.getByRole("button", { name: "Unfreeze wallet" })).toBeVisible(),
        T,
      );

      fireEvent.click(screen.getByRole("button", { name: "Unfreeze wallet" }));
      const unfreezeDialog = await screen.findByRole("dialog", { name: "Unfreeze wallet" }, T);
      fireEvent.click(within(unfreezeDialog).getByRole("button", { name: "Unfreeze wallet" }));
      expect(await screen.findByText("Wallet unfrozen", {}, T)).toBeVisible();

      // Add a refund ($5.00 -> balance $57.00 -> $62.00) and reverse an entry (original stays).
      const beforeEntries = within(ledger).getAllByRole("listitem").length;
      fireEvent.click(screen.getByRole("button", { name: "Add ledger entry" }));
      const refundDialog = await screen.findByRole("dialog", { name: "Add ledger entry" }, T);
      fireEvent.change(within(refundDialog).getByLabelText(/Amount/), {
        target: { value: "5.00" },
      });
      fireEvent.click(within(refundDialog).getByRole("button", { name: "Record entry" }));
      const refundToast = await screen.findByText("Ledger entry recorded", {}, T);
      expect(refundToast.textContent).not.toContain("5.00");
      await waitFor(
        () => expect(within(ledger).getAllByRole("listitem")).toHaveLength(beforeEntries + 1),
        T,
      );

      fireEvent.click(screen.getByRole("button", { name: "Add ledger entry" }));
      const revDialog = await screen.findByRole("dialog", { name: "Add ledger entry" }, T);
      fireEvent.change(within(revDialog).getByLabelText(/Entry kind/), {
        target: { value: "reversal" },
      });
      expect(within(revDialog).queryByLabelText(/Amount/)).not.toBeInTheDocument();
      const entryPicker = within(revDialog).getByLabelText<HTMLSelectElement>(/Entry to reverse/);
      fireEvent.change(entryPicker, { target: { value: entryPicker.options[1]!.value } });
      fireEvent.click(within(revDialog).getByRole("button", { name: "Record entry" }));
      expect(await screen.findByText("Ledger entry recorded", {}, T)).toBeVisible();
      await waitFor(() => {
        expect(within(ledger).getAllByRole("listitem")).toHaveLength(beforeEntries + 2);
        expect(within(ledger).getByText("Reverses an earlier entry")).toBeVisible();
      }, T);

      // Offline: every L1 write button on WalletDetail is disabled with "Needs a connection".
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Top up" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Set spending limits" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Freeze wallet" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add ledger entry" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThanOrEqual(1);
      setOnline(online, true);

      // Cards tab: report lost then block the lost card; no unblock control.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Cards" }));
      const cardList = await screen.findByRole("list", { name: "Cards" }, T);
      const card1301 = (await within(cardList).findByText("Card ending 1301", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(card1301).getByRole("button", { name: "Report lost" }));
      const lostDialog = await screen.findByRole("dialog", { name: "Report card lost" }, T);
      fireEvent.click(within(lostDialog).getByRole("button", { name: "Report lost" }));
      expect(await screen.findByText("Card reported lost", {}, T)).toBeVisible();

      await waitFor(
        () =>
          expect(within(cardList).getByText("Card ending 1301").closest("li")!).toHaveTextContent(
            "Lost",
          ),
        T,
      );
      const lostCard = within(cardList).getByText("Card ending 1301").closest("li")!;
      fireEvent.click(within(lostCard).getByRole("button", { name: "Block card" }));
      const blockDialog = await screen.findByRole("dialog", { name: "Block card" }, T);
      fireEvent.click(within(blockDialog).getByRole("button", { name: "Block card" }));
      const blockToast = await screen.findByText("Card blocked", {}, T);
      expect(blockToast.textContent).not.toContain("1301");
      await waitFor(() => {
        const blocked = within(cardList).getByText("Card ending 1301").closest("li")!;
        expect(blocked).toHaveTextContent("Blocked");
        expect(
          within(blocked).queryByRole("button", { name: "Report lost" }),
        ).not.toBeInTheDocument();
        expect(
          within(blocked).queryByRole("button", { name: "Block card" }),
        ).not.toBeInTheDocument();
        expect(within(blocked).getByRole("button", { name: "Replace card" })).toBeVisible();
      }, T);

      // Access taps tab: record online, then queue offline and send exactly once on reconnect.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Access taps" }));
      await screen.findByRole("list", { name: "Access taps" }, T);

      const recordBtn = await screen.findByRole("button", { name: "Record tap" }, T);
      await waitFor(() => expect(recordBtn).toBeEnabled(), T);
      fireEvent.click(recordBtn);
      const tapDialog = await screen.findByRole("dialog", { name: "Record access tap" }, T);
      // Nobody is chosen beforehand; the digits find the card and choose it when it is the only one.
      expect(within(tapDialog).getByRole("combobox", { name: /^Card/ })).toHaveValue("");
      const digits = within(tapDialog).getByLabelText(/Last 4 digits/);
      fireEvent.change(digits, { target: { value: "0000" } });
      expect(
        await within(tapDialog).findByText("No card ends in these digits.", {}, T),
      ).toBeVisible();
      fireEvent.change(digits, { target: { value: "1301" } });
      expect(
        await within(tapDialog).findByRole(
          "option",
          { name: `Card ending 1301 · ${jordanName}`, selected: true },
          T,
        ),
      ).toBeInTheDocument();
      expect(fetchSpy.mock.calls.map(([req]) => String((req as Request).url ?? req))).not.toEqual(
        expect.arrayContaining([expect.stringContaining("1301")]),
      );
      fireEvent.change(within(tapDialog).getByLabelText(/Reader ID/), {
        target: { value: "rdr-nb-gate1" },
      });
      fireEvent.click(within(tapDialog).getByRole("button", { name: "Save tap" }));
      const tapToast = await screen.findByText("Tap recorded", {}, T);
      expect(tapToast.textContent).not.toContain("1301");
      expect(tapToast.textContent).not.toContain("rdr-nb-gate1");

      const countNbTaps = () =>
        mockDb.accessTaps.filter((row) => row.tenantId === TENANT.northbridge).length;
      const beforeOffline = countNbTaps();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Record tap" }));
      const offDialog = await screen.findByRole("dialog", { name: "Record access tap" }, T);
      // Without a connection the digits narrow the cards on this device.
      fireEvent.change(within(offDialog).getByLabelText(/Last 4 digits/), {
        target: { value: "1301" },
      });
      const offCard = within(offDialog).getByRole<HTMLSelectElement>("combobox", { name: /^Card/ });
      expect(offCard).toHaveValue("");
      expect(offCard.options).toHaveLength(2);
      fireEvent.change(offCard, { target: { value: offCard.options[1]!.value } });
      fireEvent.change(within(offDialog).getByLabelText(/Reader ID/), {
        target: { value: "rdr-nb-offline" },
      });
      fireEvent.change(within(offDialog).getByLabelText(/Result/), {
        target: { value: "denied" },
      });
      fireEvent.change(within(offDialog).getByLabelText(/Denied reason/), {
        target: { value: "out_of_hours" },
      });
      fireEvent.click(within(offDialog).getByRole("button", { name: "Save tap" }));

      const queuedToast = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queuedToast.textContent).not.toContain("1301");
      expect(countNbTaps()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countNbTaps()).toBe(beforeOffline + 1), T);
      const tapPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes("/access-taps") && method === "POST";
      });
      expect(tapPosts).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("denies a teacher with No access and sends no M56 request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      const m56Calls = fetchSpy.mock.calls.filter(([req]) => {
        const url = req instanceof Request ? req.url : String(req);
        return /\/(wallets|campus-cards|access-taps)/.test(url);
      });
      expect(m56Calls).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("lets a manager issue and replace campus cards with validation, active-holder filtering, and offline disabling", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Cards" }, T));
      const cardList = await screen.findByRole("list", { name: "Cards" }, T);

      // Active card has no Replace card button.
      const card1301 = (await within(cardList).findByText("Card ending 1301", {}, T)).closest(
        "li",
      )!;
      expect(
        within(card1301).queryByRole("button", { name: "Replace card" }),
      ).not.toBeInTheDocument();

      // Report card 1301 lost so its holder has no active card and Replace card appears.
      fireEvent.click(within(card1301).getByRole("button", { name: "Report lost" }));
      const lostDialog = await screen.findByRole("dialog", { name: "Report card lost" }, T);
      fireEvent.click(within(lostDialog).getByRole("button", { name: "Report lost" }));
      await waitFor(
        () =>
          expect(within(cardList).getByText("Card ending 1301").closest("li")!).toHaveTextContent(
            "Lost",
          ),
        T,
      );

      // Offline disables both Issue card and Replace card.
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Issue card" })).toBeDisabled();
      const lostCard = within(cardList).getByText("Card ending 1301").closest("li")!;
      expect(within(lostCard).getByRole("button", { name: "Replace card" })).toBeDisabled();
      setOnline(online, true);

      // Holders who already have an active card are not offered in Issue card.
      const activeHolderKeys = new Set(
        mockDb.campusCards
          .filter((c) => c.tenantId === TENANT.northbridge && c.status === "active")
          .map((c) => `${c.holderKind}:${c.holderRefId}`),
      );
      fireEvent.click(screen.getByRole("button", { name: "Issue card" }));
      const issueDialog = await screen.findByRole("dialog", { name: "Issue a campus card" }, T);
      const holderSelect = await within(issueDialog).findByLabelText<HTMLSelectElement>(
        /Card holder/,
        {},
        T,
      );
      const offeredKeys = Array.from(holderSelect.options).map((o) => o.value);
      expect(offeredKeys.length).toBeGreaterThan(0);
      for (const key of offeredKeys) expect(activeHolderKeys.has(key)).toBe(false);

      // 3 digits or 5 digits shows field error and sends nothing.
      fetchSpy.mockClear();
      const last4Input = within(issueDialog).getByLabelText(/Last 4 digits/);
      fireEvent.change(last4Input, { target: { value: "123" } });
      fireEvent.click(within(issueDialog).getByRole("button", { name: "Issue" }));
      expect(await within(issueDialog).findByText("Enter exactly 4 digits", {}, T)).toBeVisible();
      fireEvent.change(last4Input, { target: { value: "12345" } });
      fireEvent.click(within(issueDialog).getByRole("button", { name: "Issue" }));
      expect(await within(issueDialog).findByText("Enter exactly 4 digits", {}, T)).toBeVisible();
      expect(
        fetchSpy.mock.calls.filter(([req, init]) => {
          const url = req instanceof Request ? req.url : String(req);
          const method = req instanceof Request ? req.method : init?.method;
          return url.endsWith("/campus-cards") && method === "POST";
        }),
      ).toHaveLength(0);

      // Valid issue sends one POST /campus-cards with only the five contract keys.
      fireEvent.change(last4Input, { target: { value: "4455" } });
      fireEvent.click(within(issueDialog).getByRole("button", { name: "Issue" }));
      expect(await screen.findByText("Card issued", {}, T)).toBeVisible();
      await waitFor(() => expect(within(cardList).getByText("Card ending 4455")).toBeVisible(), T);
      const issuePosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/campus-cards") && method === "POST";
      });
      expect(issuePosts).toHaveLength(1);
      const sentReq = issuePosts[0]![0];
      const sentBody =
        sentReq instanceof Request
          ? await sentReq.clone().json()
          : JSON.parse(String(issuePosts[0]![1]?.body));
      expect(Object.keys(sentBody).sort()).toEqual([
        "cardNumberLast4",
        "expiresOn",
        "form",
        "holderKind",
        "holderRefId",
      ]);

      // Report the new card 4455 lost, then replace it: new card listed, old card stays Lost.
      const card4455 = within(cardList).getByText("Card ending 4455").closest("li")!;
      fireEvent.click(within(card4455).getByRole("button", { name: "Report lost" }));
      const lostDialog2 = await screen.findByRole("dialog", { name: "Report card lost" }, T);
      fireEvent.click(within(lostDialog2).getByRole("button", { name: "Report lost" }));
      await waitFor(
        () =>
          expect(within(cardList).getByText("Card ending 4455").closest("li")!).toHaveTextContent(
            "Lost",
          ),
        T,
      );
      fireEvent.click(
        within(within(cardList).getByText("Card ending 4455").closest("li")!).getByRole("button", {
          name: "Replace card",
        }),
      );
      const replaceDialog = await screen.findByRole("dialog", { name: "Replace this card" }, T);
      fireEvent.change(within(replaceDialog).getByLabelText(/Last 4 digits/), {
        target: { value: "6677" },
      });
      fireEvent.click(within(replaceDialog).getByRole("button", { name: "Issue" }));
      expect(await screen.findByText("Card replaced", {}, T)).toBeVisible();
      await waitFor(() => {
        expect(within(cardList).getByText("Card ending 6677")).toBeVisible();
        expect(within(cardList).getByText("Card ending 4455").closest("li")!).toHaveTextContent(
          "Lost",
        );
      }, T);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
