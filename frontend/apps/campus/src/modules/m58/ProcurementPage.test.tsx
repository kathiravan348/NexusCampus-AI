import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/procurement";
const aiLabel = "AI suggestion — a person decides";

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe("ProcurementPage (M58)", () => {
  it("shows vendors without contact details and only own requisitions to a Riverside teacher without MANAGE or INVOICE requests", async () => {
    const teacher = persona(tenant, "teacher");
    const teacherUser = mockDb.users.find((row) => row.id === teacher.userId)!;
    const teacherProfile = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === tenant && row.kind === "staff" && row.personId === teacherUser.personId,
    )!;
    const tenantVendors = mockDb.vendors.filter((row) => row.tenantId === tenant);
    const stationers = tenantVendors.find((row) => row.code === "AVS-01")!;
    const blockedVendor = tenantVendors.find((row) => row.status === "blocked")!;
    const tenantReqs = mockDb.purchaseRequisitions.filter((row) => row.tenantId === tenant);
    const ownReq = tenantReqs.find((row) => row.requestedByStaffProfileId === teacherProfile.id)!;
    const otherReq = tenantReqs.find((row) => row.requestedByStaffProfileId !== teacherProfile.id)!;

    const requestedUrls: string[] = [];
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      requestedUrls.push(requestUrl(input));
      return realFetch(input, init);
    });

    try {
      const { router } = renderApp(route, { as: teacher, modules: MODULES });

      expect(
        await screen.findByRole("heading", { level: 1, name: "Procurement & vendors" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );
      expect(screen.getByRole("tab", { name: "Requisitions" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Orders & receipts" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Invoices & matching" })).not.toBeInTheDocument();

      const vendorsList = await screen.findByRole("list", { name: "Vendors" });
      expect(within(vendorsList).getAllByRole("listitem")).toHaveLength(tenantVendors.length);
      expect(within(vendorsList).getByText(stationers.name)).toBeInTheDocument();
      expect(within(vendorsList).getByText(`Code: ${stationers.code}`)).toBeInTheDocument();
      expect(within(vendorsList).getByText(blockedVendor.name)).toBeInTheDocument();
      expect(within(vendorsList).getByText("Blocked")).toBeInTheDocument();
      expect(within(vendorsList).queryByText(stationers.contactName!)).not.toBeInTheDocument();
      expect(within(vendorsList).queryByText(stationers.contactEmail!)).not.toBeInTheDocument();
      expect(within(vendorsList).queryByText(stationers.phone!)).not.toBeInTheDocument();

      const reqList = await screen.findByRole("list", { name: "Purchase requisitions" });
      expect(within(reqList).getAllByRole("listitem")).toHaveLength(1);
      expect(within(reqList).getByText(ownReq.number)).toBeInTheDocument();
      expect(within(reqList).getByText(ownReq.purpose)).toBeInTheDocument();
      expect(within(reqList).queryByText(otherReq.number)).not.toBeInTheDocument();

      fireEvent.click(within(reqList).getByRole("button", { name: "View details" }));
      const linesList = await within(reqList).findByRole("list", { name: "Requisition lines" });
      const firstLine = ownReq.lines[0]!;
      expect(within(linesList).getByText(firstLine.description)).toBeInTheDocument();
      expect(
        within(linesList).getByText(
          `Estimated unit cost: ${formatMoney(firstLine.estimatedUnitCost, ownReq.currency, "en")}`,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Vendor quotes" })).not.toBeInTheDocument();
      expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();

      expect(requestedUrls.some((url) => url.includes("/vendor-quotes"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/procurement-quote-comparisons"))).toBe(
        false,
      );
      expect(requestedUrls.some((url) => url.includes("/purchase-orders"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/goods-receipts"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/vendor-invoices"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/purchase-three-way-matches"))).toBe(false);
      expect(router.state.location.pathname).toBe(route);
      expect(router.state.location.search).toBe("");
      expect(document.title).not.toContain(stationers.name);
      expect(document.title).not.toContain(ownReq.number);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows all requisitions, vendor quotes and AI quote comparison with human-decision text to a Riverside admin", async () => {
    const req = mockDb.purchaseRequisitions.find(
      (row) => row.tenantId === tenant && row.number === "PR-RV-001",
    )!;
    const quotes = mockDb.vendorQuotes.filter((row) => row.requisitionId === req.id);
    const comparison = mockDb.procurementQuoteComparisons.find(
      (row) => row.requisitionId === req.id,
    )!;

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });

    expect(await screen.findByRole("tab", { name: "Orders & receipts" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Invoices & matching" })).toBeInTheDocument();

    const reqList = await screen.findByRole("list", { name: "Purchase requisitions" });
    const reqItems = within(reqList).getAllByRole("listitem");
    expect(reqItems).toHaveLength(2);

    const card = reqItems.find((item) => within(item).queryByText(req.number))!;
    fireEvent.click(within(card).getByRole("button", { name: "View details" }));

    const quotesList = await within(card).findByRole("list", { name: "Vendor quotes" });
    expect(within(quotesList).getAllByRole("listitem")).toHaveLength(quotes.length);
    for (const quote of quotes) {
      expect(within(quotesList).getByText(quote.quoteRef)).toBeInTheDocument();
    }

    const comparisonList = await within(card).findByRole("list", { name: "AI quote comparison" });
    expect(within(comparisonList).getByText(aiLabel)).toBeInTheDocument();
    expect(within(comparisonList).getByText("Overridden")).toBeInTheDocument();
    expect(
      within(comparisonList).getByText("Recommended quote: Q-RV-001 — Aire Valley Stationers"),
    ).toBeInTheDocument();
    expect(
      within(comparisonList).getByText("Chosen quote: Q-RV-002 — Yorkshire School Supply"),
    ).toBeInTheDocument();
    expect(within(comparisonList).getByText(comparison.reasons[0]!)).toBeInTheDocument();
    const rankedList = within(comparisonList).getByRole("list", { name: "Ranked quotes" });
    expect(within(rankedList).getAllByRole("listitem")).toHaveLength(2);
    expect(within(rankedList).getByText("Recommended")).toBeInTheDocument();
  });

  it("shows Invoices & matching without Orders & receipts for a user with m58.invoice.match but not MANAGE", async () => {
    const teacher = persona(tenant, "teacher");
    const teacherRoles = mockDb.roles.filter((role) => role.tenantId === tenant);
    const invoice = mockDb.vendorInvoices.find((row) => row.tenantId === tenant)!;

    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant && !role.permissions.includes("m58.procurement.manage")) {
        mockDb.roles[index] = {
          ...role,
          permissions: [...new Set([...role.permissions, "m58.invoice.match"])],
        };
      }
    }
    expect(teacherRoles.length).toBeGreaterThan(0);

    const requestedUrls: string[] = [];
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      requestedUrls.push(requestUrl(input));
      return realFetch(input, init);
    });

    try {
      renderApp(route, { as: teacher, modules: MODULES });

      expect(await screen.findByRole("tab", { name: "Requisitions" })).toBeInTheDocument();
      const invoicesTab = await screen.findByRole("tab", { name: "Invoices & matching" });
      expect(screen.queryByRole("tab", { name: "Orders & receipts" })).not.toBeInTheDocument();

      fireEvent.mouseDown(invoicesTab);
      const invoicesList = await screen.findByRole("list", { name: "Vendor invoices" });
      expect(within(invoicesList).getByText(invoice.invoiceNumber)).toBeInTheDocument();
      expect(within(invoicesList).getByText("Quantity mismatch")).toBeInTheDocument();

      expect(requestedUrls.some((url) => url.includes("/purchase-orders"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/goods-receipts"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/vendor-quotes"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/procurement-quote-comparisons"))).toBe(
        false,
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)(
    "hides the menu entry and blocks the procurement route for a Riverside %s",
    async (role) => {
      const user = persona(tenant, role);
      const home = renderApp("/", { as: user, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      expect(
        within(nav).queryByRole("link", { name: "Procurement & vendors" }),
      ).not.toBeInTheDocument();
      home.unmount();

      renderApp(route, { as: user, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    },
  );

  it("shows cached vendors and requisitions with the offline note when offline", async () => {
    const teacher = persona(tenant, "teacher");
    const teacherUser = mockDb.users.find((row) => row.id === teacher.userId)!;
    const teacherProfile = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === tenant && row.kind === "staff" && row.personId === teacherUser.personId,
    )!;
    const stationers = mockDb.vendors.find(
      (row) => row.tenantId === tenant && row.code === "AVS-01",
    )!;
    const ownReq = mockDb.purchaseRequisitions.find(
      (row) => row.tenantId === tenant && row.requestedByStaffProfileId === teacherProfile.id,
    )!;
    const db = freshDb();

    const initial = renderApp(route, { as: teacher, modules: MODULES, db });
    const reqList = await screen.findByRole("list", { name: "Purchase requisitions" });
    expect(within(reqList).getByText(ownReq.number)).toBeInTheDocument();

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: teacher.tenantId, userId: teacher.userId },
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((query) => query.queryKey.includes("vendors"))).toBe(true);
        expect(queries.some((query) => query.queryKey.includes("purchase-requisitions"))).toBe(
          true,
        );
      },
      { timeout: 5000 },
    );

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      initial.unmount();

      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(
        await screen.findByText(
          "You are offline. Previously loaded information is available where saved.",
        ),
      ).toBeInTheDocument();
      const cachedVendors = await screen.findByRole("list", { name: "Vendors" });
      expect(within(cachedVendors).getByText(stationers.name)).toBeInTheDocument();
      const cachedReqs = await screen.findByRole("list", { name: "Purchase requisitions" });
      expect(within(cachedReqs).getByText(ownReq.number)).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
