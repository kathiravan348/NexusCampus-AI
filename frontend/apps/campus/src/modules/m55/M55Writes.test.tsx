import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { personName } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/store";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M55 writes (Campus store)", () => {
  it("lets a Northbridge admin manage products/variants, orders, restock decisions, online/offline till sales and returns, and disables L1 writes offline", async () => {
    const nbOrder = mockDb.shopOrders.find((o) => o.tenantId === TENANT.northbridge)!;
    mockDb.shopOrders.push({
      ...nbOrder,
      id: "so-nb-ready-target",
      payment: "online",
      walletEntryId: null,
      providerReference: "pay_nb_001",
      status: "paid",
      collectedAt: null,
      createdAt: "2026-12-16T08:00:00Z",
      updatedAt: "2026-12-16T08:00:00Z",
    });

    const nbRestock = mockDb.restockSuggestions.find((r) => r.tenantId === TENANT.northbridge)!;
    mockDb.restockSuggestions.push(
      {
        ...nbRestock,
        id: "rs-nb-pending-accept",
        decision: "pending",
        decidedByStaffProfileId: null,
        decidedAt: null,
        createdAt: "2026-12-17T08:00:00Z",
      },
      {
        ...nbRestock,
        id: "rs-nb-pending-edit",
        decision: "pending",
        decidedByStaffProfileId: null,
        decidedAt: null,
        createdAt: "2026-12-17T09:00:00Z",
      },
    );

    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-till-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      const productList = await screen.findByRole("list", { name: "Products" }, T);

      // Add a product.
      fireEvent.click(screen.getByRole("button", { name: "Add product" }));
      const prodDialog = await screen.findByRole("dialog", { name: "Add product" }, T);
      fireEvent.change(within(prodDialog).getByLabelText(/Product name/), {
        target: { value: "Lab apron" },
      });
      fireEvent.click(within(prodDialog).getByRole("button", { name: "Save product" }));
      const prodToast = await screen.findByText("Product added", {}, T);
      expect(prodToast.textContent).not.toContain("Lab apron");
      const apronHeading = await within(productList).findByText("Lab apron", {}, T);
      const apronCard = apronHeading.closest("li")!;

      // Show variants, add a variant, test duplicate SKU 409, then deactivate the variant.
      fireEvent.click(within(apronCard).getByRole("button", { name: "Show variants" }));
      fireEvent.click(await within(apronCard).findByRole("button", { name: "Add variant" }, T));
      const varDialog = await screen.findByRole("dialog", { name: "Add variant" }, T);
      fireEvent.change(within(varDialog).getByLabelText(/Variant label/), {
        target: { value: "Medium" },
      });
      fireEvent.change(within(varDialog).getByLabelText(/SKU/), {
        target: { value: "APRON-M" },
      });
      fireEvent.change(within(varDialog).getByLabelText(/Price/), {
        target: { value: "12.50" },
      });
      fireEvent.click(within(varDialog).getByRole("button", { name: "Save variant" }));
      const varToast = await screen.findByText("Variant added", {}, T);
      expect(varToast.textContent).not.toContain("12.50");
      expect(await within(apronCard).findByText("Medium", {}, T)).toBeVisible();

      // Duplicate SKU shows field error.
      fireEvent.click(within(apronCard).getByRole("button", { name: "Add variant" }));
      const dupDialog = await screen.findByRole("dialog", { name: "Add variant" }, T);
      fireEvent.change(within(dupDialog).getByLabelText(/Variant label/), {
        target: { value: "Large" },
      });
      fireEvent.change(within(dupDialog).getByLabelText(/SKU/), {
        target: { value: "APRON-M" },
      });
      fireEvent.change(within(dupDialog).getByLabelText(/Price/), {
        target: { value: "13.00" },
      });
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Save variant" }));
      expect(await within(dupDialog).findByText("SKU already in use", {}, T)).toBeVisible();
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Cancel" }));

      // Deactivate the variant via Edit.
      const medItem = within(apronCard).getByText("Medium").closest("li")!;
      fireEvent.click(within(medItem).getByRole("button", { name: "Edit" }));
      const editVarDialog = await screen.findByRole("dialog", { name: "Edit variant" }, T);
      fireEvent.click(within(editVarDialog).getByRole("switch", { name: "Active" }));
      fireEvent.click(within(editVarDialog).getByRole("button", { name: "Save variant" }));
      expect(await screen.findByText("Variant updated", {}, T)).toBeVisible();
      await waitFor(
        () => expect(within(apronCard).queryByText("Medium")).not.toBeInTheDocument(),
        T,
      );

      // Offline disables L1 product controls with "Needs a connection".
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Add product" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      setOnline(online, true);

      // Orders tab: mark paid online order ready then collected, and cancel paid wallet order.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
      const orderList = await screen.findByRole("list", { name: "Orders" }, T);
      const readyBtns = await within(orderList).findAllByRole("button", { name: "Mark ready" }, T);
      const onlineCard = within(orderList).getByText("Online").closest("li")!;
      expect(readyBtns.length).toBeGreaterThanOrEqual(2);
      fireEvent.click(within(onlineCard).getByRole("button", { name: "Mark ready" }));
      expect(await screen.findByText("Order marked ready", {}, T)).toBeVisible();
      fireEvent.click(await within(onlineCard).findByRole("button", { name: "Mark collected" }, T));
      expect(await screen.findByText("Order marked collected", {}, T)).toBeVisible();

      const walletCard = within(orderList).getByText("Wallet").closest("li")!;
      fireEvent.click(within(walletCard).getByRole("button", { name: "Cancel" }));
      const cancelDialog = await screen.findByRole("dialog", { name: "Cancel order" }, T);
      expect(
        within(cancelDialog).getByText("A wallet payment is refunded to the wallet."),
      ).toBeVisible();
      fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel order" }));
      expect(await screen.findByText("Order cancelled", {}, T)).toBeVisible();

      // Offline disables Place order.
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Place order" })).toBeDisabled();
      setOnline(online, true);

      // Restock tab: accept one pending suggestion, edit another; decided items show no controls.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Restock suggestions" }));
      const restockList = await screen.findByRole("list", { name: "Restock suggestions" }, T);
      const acceptBtns = await within(restockList).findAllByRole("button", { name: "Accept" }, T);
      expect(acceptBtns).toHaveLength(2);
      fireEvent.click(acceptBtns[0]!);
      expect(await screen.findByText("Restock suggestion accepted", {}, T)).toBeVisible();

      const editBtn = await within(restockList).findByRole("button", { name: "Edit" }, T);
      fireEvent.click(editBtn);
      const editRestock = await screen.findByRole("dialog", { name: "Edit restock quantities" }, T);
      const qtyInput = within(editRestock).getAllByRole("textbox")[0]!;
      fireEvent.change(qtyInput, { target: { value: "25" } });
      fireEvent.click(within(editRestock).getByRole("button", { name: "Save decision" }));
      expect(await screen.findByText("Restock suggestion saved as edited", {}, T)).toBeVisible();
      await waitFor(
        () =>
          expect(
            within(restockList).queryByRole("button", { name: "Accept" }),
          ).not.toBeInTheDocument(),
        T,
      );

      // Till sales tab: record online sale and return, then queue offline sale and replay once.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Till sales" }));
      await screen.findByRole("list", { name: "Till sales" }, T);
      const tillBtn = await screen.findByRole("button", { name: "Record till sale" }, T);
      await waitFor(() => expect(tillBtn).toBeEnabled(), T);

      // Online cash sale.
      fireEvent.click(tillBtn);
      const saleDialog = await screen.findByRole(
        "dialog",
        { name: "Record till sale or return" },
        T,
      );
      await waitFor(
        () =>
          expect(within(saleDialog).getByRole("button", { name: "Record entry" })).toBeEnabled(),
        T,
      );
      fireEvent.click(within(saleDialog).getByRole("button", { name: "Record entry" }));
      const saleToast = await screen.findByText("Sale recorded", {}, T);
      expect(saleToast.textContent).not.toContain("$");

      // Online return against loaded sale.
      fireEvent.click(tillBtn);
      const retDialog = await screen.findByRole(
        "dialog",
        { name: "Record till sale or return" },
        T,
      );
      fireEvent.change(within(retDialog).getByLabelText(/Type/), { target: { value: "return" } });
      await waitFor(
        () => expect(within(retDialog).getByRole("button", { name: "Record entry" })).toBeEnabled(),
        T,
      );
      fireEvent.click(within(retDialog).getByRole("button", { name: "Record entry" }));
      expect(await screen.findByText("Return recorded", {}, T)).toBeVisible();

      // Offline till sale queues and sends exactly one POST /shop-sales on reconnect.
      const countSales = () =>
        mockDb.shopSales.filter((s) => s.tenantId === TENANT.northbridge).length;
      const beforeOffline = countSales();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Record till sale" }));
      const offDialog = await screen.findByRole(
        "dialog",
        { name: "Record till sale or return" },
        T,
      );
      await waitFor(
        () => expect(within(offDialog).getByRole("button", { name: "Record entry" })).toBeEnabled(),
        T,
      );
      fireEvent.click(within(offDialog).getByRole("button", { name: "Record entry" }));
      expect(
        await screen.findByText("Saved on this device — sends when back online", {}, T),
      ).toBeVisible();
      expect(countSales()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countSales()).toBe(beforeOffline + 1), T);
      const salePosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes("/shop-sales") && method === "POST";
      });
      expect(salePosts).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a Northbridge guardian place wallet, online and cash orders, cancel a placed cash order, and hides manager/till controls", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    await screen.findByRole("list", { name: "Products" }, T);
    expect(screen.queryByRole("button", { name: "Add product" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Till sales" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Restock suggestions" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const placeBtn = await screen.findByRole("button", { name: "Place order" }, T);
    expect(screen.queryByRole("button", { name: "Mark ready" })).not.toBeInTheDocument();

    // Wallet order (toast has no amount).
    fireEvent.click(placeBtn);
    const wDialog = await screen.findByRole("dialog", { name: "Place order" }, T);
    await waitFor(
      () => expect(within(wDialog).getByRole("button", { name: "Place order" })).toBeEnabled(),
      T,
    );
    fireEvent.click(within(wDialog).getByRole("button", { name: "Place order" }));
    const wToast = await screen.findByText("Order placed", {}, T);
    expect(wToast.textContent).not.toContain("$");
    const orderList = await screen.findByRole("list", { name: "Orders" }, T);
    expect(within(orderList).queryByRole("button", { name: "Mark ready" })).not.toBeInTheDocument();

    // Online order with provider reference (toast has no reference or amount).
    fireEvent.click(screen.getByRole("button", { name: "Place order" }));
    const oDialog = await screen.findByRole("dialog", { name: "Place order" }, T);
    await waitFor(
      () => expect(within(oDialog).getByRole("button", { name: "Place order" })).toBeEnabled(),
      T,
    );
    fireEvent.change(within(oDialog).getByLabelText(/Payment method/), {
      target: { value: "online" },
    });
    fireEvent.change(within(oDialog).getByLabelText(/Provider reference/), {
      target: { value: "PAY-REF-SECRET-77" },
    });
    fireEvent.click(within(oDialog).getByRole("button", { name: "Place order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
    const oToast = await screen.findByText("Order placed", {}, T);
    expect(oToast.textContent).not.toContain("PAY-REF-SECRET-77");
    expect(oToast.textContent).not.toContain("$");

    // Cash on collection order (placed) -> guardian cancels it.
    fireEvent.click(screen.getByRole("button", { name: "Place order" }));
    const cDialog = await screen.findByRole("dialog", { name: "Place order" }, T);
    await waitFor(
      () => expect(within(cDialog).getByRole("button", { name: "Place order" })).toBeEnabled(),
      T,
    );
    fireEvent.change(within(cDialog).getByLabelText(/Payment method/), {
      target: { value: "cash_on_collection" },
    });
    fireEvent.click(within(cDialog).getByRole("button", { name: "Place order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
    const cashCard = (await within(orderList).findByText("Pay on collection", {}, T)).closest(
      "li",
    )!;
    fireEvent.click(within(cashCard).getByRole("button", { name: "Cancel" }));
    const confirmCancel = await screen.findByRole("dialog", { name: "Cancel order" }, T);
    fireEvent.click(within(confirmCancel).getByRole("button", { name: "Cancel order" }));
    expect(await screen.findByText("Order cancelled", {}, T)).toBeVisible();
  });

  it("shows read screens only to a teacher with no write controls and sends no M55 write", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      const productList = await screen.findByRole("list", { name: "Products" }, T);
      expect(await within(productList).findByText("Studio tool kit", {}, T)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Add product" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Orders" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Till sales" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Restock suggestions" })).not.toBeInTheDocument();

      const writes = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : (init?.method ?? "GET");
        return /\/(shop-|restock-)/.test(url) && method !== "GET";
      });
      expect(writes).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("finds the wallet at the till by the last 4 digits of the card, and forgets it when the payment changes", async () => {
    const wallet = mockDb.wallets.find(
      (w) => w.tenantId === TENANT.northbridge && w.holderKind === "learner",
    )!;
    wallet.status = "active";
    const card = mockDb.campusCards.find(
      (c) => c.tenantId === TENANT.northbridge && c.holderRefId === wallet.holderRefId,
    )!;
    card.status = "active";
    card.cardNumberLast4 = "9731";
    const learner = mockDb.learners.find((row) => row.roleProfileId === wallet.holderRefId)!;
    const person = mockDb.people.find((row) => row.id === learner.personId)!;

    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-till-03" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      await screen.findByRole("list", { name: "Products" }, T);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Till sales" }));
      const tillBtn = await screen.findByRole("button", { name: "Record till sale" }, T);
      await waitFor(() => expect(tillBtn).toBeEnabled(), T);
      fireEvent.click(tillBtn);
      const dialog = within(
        await screen.findByRole("dialog", { name: "Record till sale or return" }, T),
      );
      const pay = (value: string) =>
        fireEvent.change(dialog.getByLabelText(/Payment method/), { target: { value } });
      const type = (value: string) =>
        fireEvent.change(dialog.getByLabelText(/Last 4 digits/), { target: { value } });
      const select = () => dialog.getByRole<HTMLSelectElement>("combobox", { name: /^Wallet/ });

      pay("wallet");
      expect(select()).toHaveValue("");
      type("0000");
      expect(
        await dialog.findByText("No active wallet belongs to a card with these digits.", {}, T),
      ).toBeVisible();
      type("9731");
      const option = await dialog.findByRole(
        "option",
        { name: new RegExp(`^Card ending 9731 · ${personName(person)}$`), selected: true },
        T,
      );
      expect(option).toHaveValue(wallet.id);
      expect(fetchSpy.mock.calls.map(([req]) => String((req as Request).url ?? req))).not.toEqual(
        expect.arrayContaining([expect.stringContaining("9731")]),
      );

      // The choice does not outlive the field that shows it.
      pay("cash");
      pay("wallet");
      expect(select()).toHaveValue("");

      // Without a connection the cards and wallets on this device are searched, and nobody is chosen.
      await waitFor(() => expect(select().options.length).toBeGreaterThan(1), T);
      setOnline(online, false);
      type("9731");
      await waitFor(() => expect(select().options).toHaveLength(2), T);
      expect(select().options[1]).toHaveValue(wallet.id);
      expect(select()).toHaveValue("");
    } finally {
      setOnline(online, true);
      online.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("shows spending-limit refusal reasons on wallet till sales and orders, keeping generic 409 text otherwise", async () => {
    const wallet = mockDb.wallets.find(
      (w) => w.tenantId === TENANT.northbridge && w.holderKind === "learner",
    )!;
    wallet.status = "active";
    wallet.balance = 500000;
    mockDb.spendingLimits = mockDb.spendingLimits.filter((row) => row.walletId !== wallet.id);
    const limit = {
      id: "nb-limit-test",
      walletId: wallet.id,
      tenantId: TENANT.northbridge,
      setByGuardianPersonId: "nb-guardian-test",
      currency: wallet.currency,
      dailyLimit: 0 as number | null,
      weeklyLimit: null as number | null,
      blockedCategories: [] as "store"[],
      updatedAt: "2026-12-20T08:00:00Z",
    };
    mockDb.spendingLimits.push(limit);

    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-till-02" });
    const beforeSales = mockDb.shopSales.filter((s) => s.tenantId === TENANT.northbridge).length;
    const beforeOrders = mockDb.shopOrders.filter((o) => o.tenantId === TENANT.northbridge).length;

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
    await screen.findByRole("list", { name: "Products" }, T);

    // Daily limit on wallet till sale.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Till sales" }));
    const tillBtn = await screen.findByRole("button", { name: "Record till sale" }, T);
    await waitFor(() => expect(tillBtn).toBeEnabled(), T);
    fireEvent.click(tillBtn);
    const saleDialog = await screen.findByRole("dialog", { name: "Record till sale or return" }, T);
    await waitFor(
      () => expect(within(saleDialog).getByRole("button", { name: "Record entry" })).toBeEnabled(),
      T,
    );
    fireEvent.change(within(saleDialog).getByLabelText(/Payment method/), {
      target: { value: "wallet" },
    });
    const walletSelect = await within(saleDialog).findByLabelText(/Wallet/, {}, T);
    await waitFor(
      () => expect(within(walletSelect).queryAllByRole("option").length).toBeGreaterThan(1),
      T,
    );
    fireEvent.change(walletSelect, { target: { value: wallet.id } });
    fireEvent.click(within(saleDialog).getByRole("button", { name: "Record entry" }));
    expect(
      await within(saleDialog).findByText("This purchase is over today's spending limit", {}, T),
    ).toBeVisible();
    expect(saleDialog).toBeVisible();
    expect(mockDb.shopSales.filter((s) => s.tenantId === TENANT.northbridge).length).toBe(
      beforeSales,
    );

    // Blocked store category on wallet till sale.
    limit.dailyLimit = null;
    limit.blockedCategories = ["store"];
    fireEvent.click(within(saleDialog).getByRole("button", { name: "Record entry" }));
    expect(
      await within(saleDialog).findByText(
        "A guardian has blocked store purchases on this wallet",
        {},
        T,
      ),
    ).toBeVisible();
    expect(saleDialog).toBeVisible();
    expect(mockDb.shopSales.filter((s) => s.tenantId === TENANT.northbridge).length).toBe(
      beforeSales,
    );

    // Generic 409 without spending_limit detail keeps the generic conflict message.
    server.use(
      http.post("*/api/v1/shop-sales", () =>
        HttpResponse.json(
          { error: { code: "conflict", message: "Conflict", details: [] } },
          { status: 409 },
        ),
      ),
    );
    fireEvent.click(within(saleDialog).getByRole("button", { name: "Record entry" }));
    expect(await within(saleDialog).findByText("Already changed — refresh", {}, T)).toBeVisible();
    fireEvent.click(within(saleDialog).getByRole("button", { name: "Cancel" }));
    server.resetHandlers();

    // Weekly limit on online wallet order.
    limit.blockedCategories = [];
    limit.weeklyLimit = 0;
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const placeBtn = await screen.findByRole("button", { name: "Place order" }, T);
    fireEvent.click(placeBtn);
    const orderDialog = await screen.findByRole("dialog", { name: "Place order" }, T);
    await waitFor(
      () => expect(within(orderDialog).getByRole("button", { name: "Place order" })).toBeEnabled(),
      T,
    );
    const holder = mockDb.learners.find((row) => row.roleProfileId === wallet.holderRefId)!;
    fireEvent.change(within(orderDialog).getByLabelText("Learner"), {
      target: { value: holder.id },
    });
    fireEvent.click(within(orderDialog).getByRole("button", { name: "Place order" }));
    expect(
      await within(orderDialog).findByText(
        "This purchase is over this week's spending limit",
        {},
        T,
      ),
    ).toBeVisible();
    expect(orderDialog).toBeVisible();
    expect(mockDb.shopOrders.filter((o) => o.tenantId === TENANT.northbridge).length).toBe(
      beforeOrders,
    );
  });
});
