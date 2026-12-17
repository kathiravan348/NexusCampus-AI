import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/canteen";
const title = "Canteen & meal plans";
const T = { timeout: 5000 } as const;

const M54_PATHS = [
  "/daily-menus",
  "/menu-items",
  "/meal-plans",
  "/pre-orders",
  "/pos-sales",
  "/demand-forecasts",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function learnerNameForId(learnerId: string): string {
  const learner = mockDb.learners.find((l) => l.id === learnerId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

afterEach(() => {
  resetMockDb();
});

describe("CanteenPage (M54)", () => {
  it("shows five tabs for Northbridge admin, menus with prices and allergens, sales with override badge only, and AI forecasts without decide controls", async () => {
    // Add an unpublished menu and an allergy-overridden sale in Northbridge to verify manager-only badges and hidden reason.
    const nbLunch = mockDb.dailyMenus.find((m) => m.tenantId === TENANT.northbridge)!;
    const nbSale = mockDb.posSales.find(
      (s) => s.tenantId === TENANT.northbridge && s.payment === "wallet",
    )!;
    nbSale.allergyOverride = {
      reason: "Parent confirmed by phone",
      byStaffProfileId: nbSale.recordedByStaffProfileId,
    };
    mockDb.dailyMenus.push({
      ...nbLunch,
      id: "dm-nb-draft",
      date: "2027-01-13",
      service: "dinner",
      itemIds: [nbLunch.itemIds[1]!],
      publishedAt: null,
    });

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Menus", "Meal plans", "Pre-orders", "Sales", "Forecasts"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Menus tab: prices, allergen badges, diet tags, unpublished badge for managers, inactive item hidden.
    expect(await screen.findByText("Black bean wrap", {}, T)).toBeVisible();
    expect(screen.getByText("$6.50")).toBeVisible();
    expect(screen.getByText("Contains: gluten")).toBeVisible();
    expect(screen.getAllByText("Vegetarian").length).toBeGreaterThan(0);
    expect(screen.getByText("Not published yet")).toBeVisible();
    expect(screen.queryByText("Oat cookie")).not.toBeInTheDocument();

    // Meal plans tab: learner name, plan name, price, status badge.
    const nbPlan = mockDb.mealPlans.find((p) => p.tenantId === TENANT.northbridge)!;
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Meal plans" }));
    const planList = await screen.findByRole("list", { name: "Meal plans" }, T);
    expect(
      await within(planList).findByText(learnerNameForId(nbPlan.learnerId), {}, T),
    ).toBeVisible();
    expect(within(planList).getByText("Weekday lunch plan")).toBeVisible();
    expect(within(planList).getByText("$80.00")).toBeVisible();
    expect(within(planList).getByText("Paused")).toBeVisible();

    // Pre-orders tab: learner name, item names, status badge.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
    const orderList = await screen.findByRole("list", { name: "Pre-orders" }, T);
    expect(await within(orderList).findByText("Items: Black bean wrap", {}, T)).toBeVisible();
    expect(within(orderList).getByText("Placed")).toBeVisible();

    // Sales tab: buyer, total, payment badge, override badge WITHOUT its reason.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Sales" }));
    const saleList = await screen.findByRole("list", { name: "Sales" }, T);
    expect(await within(saleList).findByText("Allergy check overridden", {}, T)).toBeVisible();
    expect(within(saleList).getByText("Guest")).toBeVisible();
    expect(within(saleList).getByText("$4.50")).toBeVisible();
    expect(screen.queryByText("Parent confirmed by phone")).not.toBeInTheDocument();

    // Forecasts tab: AI suggestion label, expected portions, waste, reasons, decision badge, NO decide controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Forecasts" }));
    const forecastList = await screen.findByRole("list", { name: "Forecasts" }, T);
    expect(
      await within(forecastList).findByText("AI suggestion — a person decides", {}, T),
    ).toBeVisible();
    expect(within(forecastList).getByText("Black bean wrap")).toBeVisible();
    expect(within(forecastList).getByText("90 portions")).toBeVisible();
    expect(within(forecastList).getByText("Expected waste: 8 portions")).toBeVisible();
    expect(within(forecastList).getByText("Edited")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /accept|edit|reject|save|order|sell|create|delete/i }),
    ).not.toBeInTheDocument();
  });

  it("shows Menus, Meal plans and Pre-orders for a guardian with their children's rows only, including a refused_allergy row without naming the allergen, and requests no sales or forecasts", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const rvRefused = mockDb.preOrders.find((o) => o.status === "refused_allergy")!;
      const rvOliverPlan = mockDb.mealPlans.find((p) => p.tenantId === TENANT.riverside)!;
      // Link a refused_allergy pre-order to Riverside guardian's child (Oliver) so the guardian sees it alongside another learner's excluded row.
      mockDb.preOrders.push({
        ...rvRefused,
        id: "po-rv-oliver-refused",
        learnerId: rvOliverPlan.learnerId,
      });

      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Menus" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Meal plans" })).toBeVisible();
      expect(screen.getByRole("tab", { name: "Pre-orders" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Forecasts" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Meal plans" }));
      const planList = await screen.findByRole("list", { name: "Meal plans" }, T);
      const planRows = within(planList).getAllByRole("listitem");
      expect(planRows).toHaveLength(1);
      expect(planRows[0]).toHaveTextContent("Weekday lunch plan");
      expect(planRows[0]).toHaveTextContent("£60.00");

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
      const orderList = await screen.findByRole("list", { name: "Pre-orders" }, T);
      const orderRows = within(orderList).getAllByRole("listitem");
      expect(orderRows).toHaveLength(1);
      expect(orderRows[0]).toHaveTextContent(
        "Refused: contains an allergen on the learner's record",
      );
      expect(orderRows[0]).not.toHaveTextContent(
        /anaphylaxis|severe|health centre|allergy record/i,
      );

      expect(requested(fetch.mock.calls, "/pos-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows only their own meal plans and pre-orders for a learner", async () => {
    const nbPlan = mockDb.mealPlans.find((p) => p.tenantId === TENANT.northbridge)!;
    const otherLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && l.id !== nbPlan.learnerId,
    )!;
    mockDb.mealPlans.push({
      ...nbPlan,
      id: "mp-nb-other",
      learnerId: otherLearner.id,
      name: "Other learner plan",
    });

    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Menus" }, T)).toBeVisible();
    expect(screen.getByRole("tab", { name: "Meal plans" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "Pre-orders" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Forecasts" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Meal plans" }));
    const planList = await screen.findByRole("list", { name: "Meal plans" }, T);
    expect(await within(planList).findByText("Weekday lunch plan", {}, T)).toBeVisible();
    expect(within(planList).queryByText("Other learner plan")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
    const orderList = await screen.findByRole("list", { name: "Pre-orders" }, T);
    expect(within(orderList).getAllByRole("listitem")).toHaveLength(1);
  });

  it("shows only Menus tab for a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Menus" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Meal plans" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Pre-orders" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Forecasts" })).not.toBeInTheDocument();
  });

  it("requests only /daily-menus and /menu-items on open, and other paths only when their tab opens", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Black bean wrap", {}, T);
      expect(requested(fetch.mock.calls, "/daily-menus")).toBe(true);
      expect(requested(fetch.mock.calls, "/menu-items")).toBe(true);
      expect(requested(fetch.mock.calls, "/meal-plans")).toBe(false);
      expect(requested(fetch.mock.calls, "/pre-orders")).toBe(false);
      expect(requested(fetch.mock.calls, "/pos-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Meal plans" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/meal-plans")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/pre-orders")).toBe(false);
      expect(requested(fetch.mock.calls, "/pos-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/pre-orders")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/pos-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Sales" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/pos-sales")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Forecasts" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/demand-forecasts")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a role without m54.menu.read no menu entry, No access on the route and requests no M54 path", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.northbridge, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => p !== "m54.menu.read");
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M54_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
