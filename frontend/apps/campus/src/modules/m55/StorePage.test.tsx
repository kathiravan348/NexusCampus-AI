import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/store";
const title = "Campus store";
const T = { timeout: 5000 } as const;

const M55_PATHS = [
  "/shop-products",
  "/variants",
  "/shop-orders",
  "/shop-sales",
  "/restock-suggestions",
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

describe("StorePage (M55)", () => {
  it("shows four tabs for Northbridge admin, variants and inactive badge with switch on, return with negative total, and AI restock without decide controls", async () => {
    // Add a return entry in Northbridge to verify the Return badge and negative total without staff or device ids.
    const nbSale = mockDb.shopSales.find((s) => s.tenantId === TENANT.northbridge)!;
    mockDb.shopSales.push({
      ...nbSale,
      id: "ss-nb-return",
      kind: "return",
      returnsSaleId: nbSale.id,
      lines: nbSale.lines.map((line) => ({ ...line, quantity: -line.quantity })),
      total: -nbSale.total,
      at: "2026-12-13T09:00:00Z",
      clientId: "55ca0099-ed4a-4af1-8ab1-ac4a5b6c7d8e",
    });

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Products", "Orders", "Till sales", "Restock suggestions"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Products tab: active products only by default; choosing a product shows variants with prices.
    const productList = await screen.findByRole("list", { name: "Products" }, T);
    expect(await within(productList).findByText("Studio tool kit", {}, T)).toBeVisible();
    expect(within(productList).queryByText("Drawing portfolio")).not.toBeInTheDocument();

    const studioCard = within(productList).getByText("Studio tool kit").closest("li")!;
    fireEvent.click(within(studioCard).getByRole("button", { name: "Show variants" }));
    expect(await within(studioCard).findByText("Starter", {}, T)).toBeVisible();
    expect(within(studioCard).getByText("$14.00")).toBeVisible();
    expect(within(studioCard).getAllByText("Made to order").length).toBeGreaterThan(0);

    // Toggle "Include inactive" switch on: inactive product appears with Inactive badge and inactive variant.
    fireEvent.click(screen.getByRole("switch", { name: "Include inactive" }));
    const portfolioHeading = await screen.findByText("Drawing portfolio", {}, T);
    expect(portfolioHeading).toBeVisible();
    const portfolioCard = portfolioHeading.closest("li")!;
    expect(within(portfolioCard).getByText("Inactive")).toBeVisible();
    fireEvent.click(within(portfolioCard).getByRole("button", { name: "Show variants" }));
    expect(await within(portfolioCard).findByText("A3", {}, T)).toBeVisible();
    expect(within(portfolioCard).getByText("$7.50")).toBeVisible();

    // Orders tab: learner name, total, payment & status badges; opened row shows variant label.
    const nbOrder = mockDb.shopOrders.find((o) => o.tenantId === TENANT.northbridge)!;
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const orderList = await screen.findByRole("list", { name: "Orders" }, T);
    expect(
      await within(orderList).findByText(learnerNameForId(nbOrder.learnerId!), {}, T),
    ).toBeVisible();
    expect(within(orderList).getByText("$14.00")).toBeVisible();
    expect(within(orderList).getByText("Wallet")).toBeVisible();
    expect(within(orderList).getByText("Paid")).toBeVisible();
    fireEvent.click(within(orderList).getByRole("button", { name: "Show items" }));
    expect(await within(orderList).findByText("Studio tool kit — Starter", {}, T)).toBeVisible();
    expect(orderList).not.toHaveTextContent(nbOrder.walletEntryId!);
    expect(orderList).not.toHaveTextContent(nbOrder.placedByPersonId);

    // Till sales tab: sale and return with negative total, no staff or device id.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Till sales" }));
    const saleList = await screen.findByRole("list", { name: "Till sales" }, T);
    expect(await within(saleList).findByText("Return", {}, T)).toBeVisible();
    expect(within(saleList).getByText("-$4.00")).toBeVisible();
    expect(within(saleList).getByText("$4.00")).toBeVisible();
    expect(saleList).not.toHaveTextContent(nbSale.deviceId!);
    expect(saleList).not.toHaveTextContent(nbSale.recordedByStaffProfileId);

    // Restock suggestions tab: AI label, variant label, quantity, reasons, decision badge, NO decide controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Restock suggestions" }));
    const restockList = await screen.findByRole("list", { name: "Restock suggestions" }, T);
    expect(
      await within(restockList).findByText("AI suggestion — a person decides", {}, T),
    ).toBeVisible();
    expect(await within(restockList).findByText("Pottery clay — 1 kg", {}, T)).toBeVisible();
    expect(within(restockList).getByText("10 units")).toBeVisible();
    expect(within(restockList).getByText("Rejected")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /accept|edit|reject|save|order|sell|create|delete/i }),
    ).not.toBeInTheDocument();
  });

  it("shows Products and Orders for a guardian with their children's and own rows only, no provider reference, and requests no sales or restock", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const rvOrder = mockDb.shopOrders.find((o) => o.tenantId === TENANT.riverside)!;
      const guardianChildren = new Set(
        mockDb.guardianRelationships
          .filter((r) => r.guardianPersonId === rvOrder.placedByPersonId)
          .map((r) => r.learnerPersonId),
      );
      const otherLearner = mockDb.learners.find(
        (l) => l.tenantId === TENANT.riverside && !guardianChildren.has(l.personId),
      ) ?? { id: "lrn-rv-other", personId: "per-rv-other" };
      // Add an online paid order for the guardian themselves ("For me") with a providerReference, plus another learner's order.
      mockDb.shopOrders.push(
        {
          ...rvOrder,
          id: "so-rv-guardian-self",
          learnerId: null,
          payment: "online",
          status: "paid",
          walletEntryId: null,
          providerReference: "pay_secret_rv_9999",
          collectedAt: null,
          createdAt: "2026-12-17T08:00:00Z",
          updatedAt: "2026-12-17T08:01:00Z",
        },
        {
          ...rvOrder,
          id: "so-rv-other-learner",
          learnerId: otherLearner.id,
          placedByPersonId: otherLearner.personId,
          total: 9_999,
          lines: [{ ...rvOrder.lines[0]!, unitPrice: 9_999, quantity: 1 }],
          createdAt: "2026-12-17T09:00:00Z",
          updatedAt: "2026-12-17T09:00:00Z",
        },
      );

      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Products" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Orders" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Till sales" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Restock suggestions" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
      const orderList = await screen.findByRole("list", { name: "Orders" }, T);
      expect(await within(orderList).findByText("For me", {}, T)).toBeVisible();
      expect(within(orderList).getByText("Online")).toBeVisible();
      expect(within(orderList).getByText("Pay on collection")).toBeVisible();
      expect(within(orderList).getAllByRole("listitem")).toHaveLength(3);
      expect(orderList).not.toHaveTextContent("pay_secret_rv_9999");
      expect(orderList).not.toHaveTextContent("£99.99");

      expect(requested(fetch.mock.calls, "/shop-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/restock-suggestions")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows only their own orders for a learner", async () => {
    const nbOrder = mockDb.shopOrders.find((o) => o.tenantId === TENANT.northbridge)!;
    const otherLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && l.id !== nbOrder.learnerId,
    )!;
    mockDb.shopOrders.push({
      ...nbOrder,
      id: "so-nb-other",
      learnerId: otherLearner.id,
      placedByPersonId: otherLearner.personId,
      total: 8_888,
      lines: [{ ...nbOrder.lines[0]!, unitPrice: 8_888, quantity: 1 }],
    });

    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Products" }, T)).toBeVisible();
    expect(screen.getByRole("tab", { name: "Orders" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Till sales" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Restock suggestions" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const orderList = await screen.findByRole("list", { name: "Orders" }, T);
    expect(await within(orderList).findByText("$14.00", {}, T)).toBeVisible();
    expect(within(orderList).getAllByRole("listitem")).toHaveLength(1);
    expect(orderList).not.toHaveTextContent("$88.88");
  });

  it("shows only Products tab for a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Products" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Orders" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Till sales" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Restock suggestions" })).not.toBeInTheDocument();
  });

  it("requests only /shop-products on open, and other paths only after their tab or a row is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Studio tool kit", {}, T);
      expect(requested(fetch.mock.calls, "/shop-products")).toBe(true);
      expect(requested(fetch.mock.calls, "/variants")).toBe(false);
      expect(requested(fetch.mock.calls, "/shop-orders")).toBe(false);
      expect(requested(fetch.mock.calls, "/shop-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/restock-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/shop-orders")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/variants")).toBe(false);
      expect(requested(fetch.mock.calls, "/shop-sales")).toBe(false);
      expect(requested(fetch.mock.calls, "/restock-suggestions")).toBe(false);

      fireEvent.click(await screen.findByRole("button", { name: "Show items" }, T));
      await waitFor(() => expect(requested(fetch.mock.calls, "/variants")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Till sales" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/shop-sales")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/restock-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Restock suggestions" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/restock-suggestions")).toBe(true),
        T,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a role without m55.store.read no menu entry, No access on the route and requests no M55 path", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.northbridge, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => p !== "m55.store.read");
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M55_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
