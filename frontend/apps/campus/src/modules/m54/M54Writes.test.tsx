import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/canteen";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function postsTo(calls: readonly (readonly unknown[])[], path: string) {
  return calls.filter(([req, init]) => {
    const url = req instanceof Request ? req.url : String(req);
    const method = req instanceof Request ? req.method : (init as RequestInit | undefined)?.method;
    return url.includes(path) && method === "POST";
  });
}

afterEach(() => {
  resetMockDb();
});

describe("M54 writes (Canteen & meal plans)", () => {
  it("lets a Northbridge admin add an item, add and publish a daily menu, add a meal plan with date validation, and accept a pending forecast", async () => {
    const nbForecast = mockDb.demandForecasts.find((f) => f.tenantId === TENANT.northbridge)!;
    mockDb.demandForecasts.push({
      ...nbForecast,
      id: "df-nb-pending",
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });

      fireEvent.click(await screen.findByRole("button", { name: "Add item" }, T));
      const itemDialog = await screen.findByRole("dialog", { name: "Add menu item" }, T);
      fireEvent.change(within(itemDialog).getByLabelText(/Item name/), {
        target: { value: "Tomato soup" },
      });
      fireEvent.change(within(itemDialog).getByLabelText(/Price/), { target: { value: "4.25" } });
      fireEvent.click(within(itemDialog).getByRole("button", { name: "Save item" }));
      const addedNotice = await screen.findByText("Menu item added", {}, T);
      expect(addedNotice.textContent).not.toContain("Tomato");
      expect(addedNotice.textContent).not.toContain("4.25");

      fireEvent.click(screen.getByRole("button", { name: "Add daily menu" }));
      const menuDialog = await screen.findByRole("dialog", { name: "Add daily menu" }, T);
      fireEvent.change(within(menuDialog).getByLabelText(/Date/), {
        target: { value: "2027-02-01" },
      });
      fireEvent.change(within(menuDialog).getByLabelText(/Service/), {
        target: { value: "dinner" },
      });
      fireEvent.click(await within(menuDialog).findByLabelText("Tomato soup", {}, T));
      fireEvent.click(within(menuDialog).getByRole("button", { name: "Save daily menu" }));
      expect(await screen.findByText("Daily menu added", {}, T)).toBeVisible();

      fireEvent.click(await screen.findByRole("button", { name: "Publish" }, T));
      const pubDialog = await screen.findByRole("dialog", { name: "Publish daily menu" }, T);
      fireEvent.click(within(pubDialog).getByRole("button", { name: "Publish menu" }));
      expect(await screen.findByText("Daily menu published", {}, T)).toBeVisible();
      await waitFor(
        () => expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument(),
        T,
      );

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Meal plans" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add meal plan" }, T));
      const planDialog = await screen.findByRole("dialog", { name: "Add meal plan" }, T);
      fireEvent.change(within(planDialog).getByLabelText(/Plan name/), {
        target: { value: "Spring lunch" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Starts on/), {
        target: { value: "2027-03-10" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Ends on/), {
        target: { value: "2027-03-01" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Price/), { target: { value: "75.00" } });
      fetchSpy.mockClear();
      fireEvent.click(within(planDialog).getByRole("button", { name: "Save meal plan" }));
      expect(
        await within(planDialog).findByText("End date must be on or after the start date.", {}, T),
      ).toBeVisible();
      expect(postsTo(fetchSpy.mock.calls, "/meal-plans")).toHaveLength(0);

      fireEvent.change(within(planDialog).getByLabelText(/Ends on/), {
        target: { value: "2027-03-31" },
      });
      fireEvent.click(within(planDialog).getByRole("button", { name: "Save meal plan" }));
      expect(await screen.findByText("Meal plan added", {}, T)).toBeVisible();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Forecasts" }));
      fireEvent.click(await screen.findByRole("button", { name: "Accept" }, T));
      expect(await screen.findByText("Forecast accepted", {}, T)).toBeVisible();
      await waitFor(
        () => expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument(),
        T,
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("records a guest cash sale, prompts for staff override on wallet allergy match, queues offline sale once and disables L1 writes offline", async () => {
    const nbCard = mockDb.campusCards.find(
      (c) =>
        c.tenantId === TENANT.northbridge && c.status === "active" && c.holderKind === "learner",
    )!;
    const nbProfile = mockDb.roleProfiles.find((p) => p.id === nbCard.holderRefId)!;
    const nbLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && l.personId === nbProfile.personId,
    )!;
    const glutenItem = mockDb.menuItems.find(
      (i) => i.tenantId === TENANT.northbridge && i.active && i.allergenTags.includes("gluten"),
    )!;
    mockDb.allergies.push({
      ...mockDb.allergies[0]!,
      id: "alg-nb-test-gluten",
      tenantId: TENANT.northbridge,
      learnerId: nbLearner.id,
      allergen: "Gluten",
      allergenTags: ["gluten"],
    });
    const nbWallet = mockDb.wallets.find(
      (w) =>
        w.tenantId === TENANT.northbridge &&
        w.holderKind === "learner" &&
        w.holderRefId === nbCard.holderRefId,
    )!;
    nbWallet.balance = 50000;
    nbWallet.status = "active";

    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Sales" }, T));
      await screen.findByRole("list", { name: "Sales" }, T);

      const openSaleBtn = await screen.findByRole("button", { name: "Record sale" }, T);
      await waitFor(() => expect(openSaleBtn).toBeEnabled(), T);
      fireEvent.click(openSaleBtn);
      const saleDialog = await screen.findByRole("dialog", { name: "Record till sale" }, T);
      const saveBtn = within(saleDialog).getByRole("button", { name: "Save sale" });
      await waitFor(() => expect(saveBtn).toBeEnabled(), T);
      fireEvent.click(saveBtn);
      const recNotice = await screen.findByText("Sale recorded", {}, T);
      expect(recNotice.textContent).not.toMatch(/\$|\d/);

      fireEvent.click(screen.getByRole("button", { name: "Record sale" }));
      const walletDialog = await screen.findByRole("dialog", { name: "Record till sale" }, T);
      const buyerSelect = within(walletDialog).getByLabelText<HTMLSelectElement>(/Buyer/);
      await waitFor(() => expect(buyerSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(buyerSelect, { target: { value: nbCard.id } });
      fireEvent.change(within(walletDialog).getByLabelText(/Payment/), {
        target: { value: "wallet" },
      });
      fireEvent.change(within(walletDialog).getByLabelText(/Item/), {
        target: { value: glutenItem.id },
      });
      fireEvent.click(within(walletDialog).getByRole("button", { name: "Save sale" }));

      expect(
        await within(walletDialog).findByText(
          "Allergy check: ask the nurse or a guardian first, then write who agreed and why",
          {},
          T,
        ),
      ).toBeVisible();
      fireEvent.change(within(walletDialog).getByLabelText(/Who agreed, and why/), {
        target: { value: "Guardian approved gluten-free bun substitute" },
      });
      fireEvent.click(within(walletDialog).getByRole("button", { name: "Override and save sale" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
      const overrideNotice = await screen.findByText("Sale recorded", {}, T);
      expect(overrideNotice.textContent).not.toContain("Guardian approved");
      expect(overrideNotice.textContent).not.toContain(nbCard.cardNumberLast4);

      const countSales = () =>
        mockDb.posSales.filter((s) => s.tenantId === TENANT.northbridge).length;
      const beforeOffline = countSales();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Record sale" }));
      const offDialog = await screen.findByRole("dialog", { name: "Record till sale" }, T);
      const offSave = within(offDialog).getByRole("button", { name: "Save sale" });
      await waitFor(() => expect(offSave).toBeEnabled(), T);
      fireEvent.click(offSave);
      const queued = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queued.textContent).not.toMatch(/\$|\d/);
      expect(countSales()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countSales()).toBe(beforeOffline + 1), T);
      expect(postsTo(fetchSpy.mock.calls, "/pos-sales")).toHaveLength(1);

      setOnline(online, false);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Menus" }));
      expect(await screen.findByRole("button", { name: "Add item" }, T)).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add daily menu" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a guardian pre-order, refuses an allergen match without naming the allergen, cancels a placed order, and hides manager and till controls", async () => {
    const rvPlan = mockDb.mealPlans.find((p) => p.tenantId === TENANT.riverside)!;
    const rvCampus = mockDb.campuses.find((c) => c.tenantId === TENANT.riverside)!;
    const baseItem = mockDb.menuItems.find((i) => i.tenantId === TENANT.riverside)!;
    const safeItem = {
      ...baseItem,
      id: "mi-rv-safe",
      name: "Plain rice bowl",
      allergenTags: [] as never[],
      active: true,
    };
    const peanutItem = {
      ...baseItem,
      id: "mi-rv-peanut",
      name: "Satay noodles",
      allergenTags: ["peanuts" as const],
      active: true,
    };
    mockDb.menuItems.push(safeItem, peanutItem);
    mockDb.allergies.push({
      ...mockDb.allergies[0]!,
      id: "alg-rv-oliver-peanut",
      tenantId: TENANT.riverside,
      learnerId: rvPlan.learnerId,
      allergen: "Peanuts",
      allergenTags: ["peanuts"],
    });
    mockDb.dailyMenus.push({
      id: "dm-rv-future",
      tenantId: TENANT.riverside,
      campusId: rvCampus.id,
      date: "2027-02-10",
      service: "lunch",
      itemIds: [safeItem.id, peanutItem.id],
      publishedAt: "2026-12-01T08:00:00Z",
    });

    renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    await screen.findByRole("tab", { name: "Menus" }, T);
    expect(screen.queryByRole("button", { name: "Add item" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pre-order" }, T));
    const dialog1 = await screen.findByRole("dialog", { name: "Place pre-order" }, T);
    fireEvent.change(within(dialog1).getByLabelText(/Daily menu/), {
      target: { value: "dm-rv-future" },
    });
    fireEvent.click(await within(dialog1).findByLabelText("Plain rice bowl", {}, T));
    fireEvent.click(within(dialog1).getByRole("button", { name: "Place pre-order" }));
    expect(await screen.findByText("Pre-order placed", {}, T)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Pre-order" }));
    const dialog2 = await screen.findByRole("dialog", { name: "Place pre-order" }, T);
    fireEvent.change(within(dialog2).getByLabelText(/Daily menu/), {
      target: { value: "dm-rv-future" },
    });
    fireEvent.click(await within(dialog2).findByLabelText("Satay noodles", {}, T));
    fireEvent.click(within(dialog2).getByRole("button", { name: "Place pre-order" }));
    const refused = await screen.findByText("Refused — allergy check: ask the canteen", {}, T);
    expect(refused.textContent).not.toMatch(/peanut/i);

    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }, T));
    const cancelDialog = await screen.findByRole("dialog", { name: "Cancel pre-order" }, T);
    fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel pre-order" }));
    expect(await screen.findByText("Pre-order cancelled", {}, T)).toBeVisible();
  });

  it("shows read-only menus with no write controls for a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByText("Black bean wrap", {}, T)).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /add item|edit|add daily menu|publish|pre-order|record sale/i,
      }),
    ).not.toBeInTheDocument();
  });
});
