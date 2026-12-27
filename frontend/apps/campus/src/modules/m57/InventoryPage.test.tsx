import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/inventory";
const aiLabel = "AI suggestion — a person decides";

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe("InventoryPage (M57)", () => {
  it("shows stores, stock levels, assets and counts to a Riverside teacher without MANAGE requests", async () => {
    const stores = mockDb.inventoryStores.filter((row) => row.tenantId === tenant);
    const north = stores.find((row) => row.code === "NORTH")!;
    const south = stores.find((row) => row.code === "SOUTH")!;
    const paper = mockDb.stockItems.find((row) => row.tenantId === tenant)!;
    const projector = mockDb.assets.find(
      (row) => row.tenantId === tenant && row.tag === "RV-PROJECTOR",
    )!;
    const auditLine = mockDb.assetAuditLines.find(
      (row) => row.tenantId === tenant && row.assetId === projector.id,
    )!;

    const requestedUrls: string[] = [];
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      requestedUrls.push(requestUrl(input));
      return realFetch(input, init);
    });

    try {
      const { router } = renderApp(route, {
        as: persona(tenant, "teacher"),
        modules: MODULES,
      });

      expect(
        await screen.findByRole("heading", { level: 1, name: "Inventory & assets" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );

      const picker = await screen.findByRole("combobox", { name: "Store" });
      expect(within(picker).getByRole("option", { selected: true })).toHaveTextContent(
        "All stores",
      );
      expect(within(picker).getByRole("option", { name: north.name })).toBeInTheDocument();
      expect(within(picker).getByRole("option", { name: south.name })).toBeInTheDocument();

      const levelsList = await screen.findByRole("list", { name: "Stock levels" });
      expect(within(levelsList).getAllByRole("listitem")).toHaveLength(2);
      expect(within(levelsList).getAllByText(paper.name)).toHaveLength(2);
      expect(within(levelsList).getAllByText("Below reorder level")).toHaveLength(2);

      const movementsList = await screen.findByRole("list", { name: "Recent movements" });
      expect(within(movementsList).getAllByRole("listitem")).toHaveLength(4);
      expect(
        screen.queryByRole("heading", { name: "Reorder suggestions" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();

      // Picking a store filters stock levels without modifying the URL.
      fireEvent.change(picker, { target: { value: south.id } });
      await waitFor(
        () => {
          const filtered = screen.getByRole("list", { name: "Stock levels" });
          expect(within(filtered).getAllByRole("listitem")).toHaveLength(1);
          expect(within(filtered).getByText(`Store: ${south.name}`)).toBeInTheDocument();
        },
        { timeout: 5000 },
      );
      expect(router.state.location.pathname).toBe(route);
      expect(router.state.location.search).toBe("");

      // Switch to Assets tab: teacher sees assets and details, never depreciation.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Assets" }));
      const assetsList = await screen.findByRole("list", { name: "Asset register" });
      expect(within(assetsList).getByText(projector.name)).toBeInTheDocument();
      const projectorCard = within(assetsList).getByText(projector.name).closest("li")!;
      fireEvent.click(within(projectorCard).getByRole("button", { name: "View details" }));
      expect(await screen.findByText("Straight line")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Depreciation" })).not.toBeInTheDocument();

      // Switch back to All stores and inspect Counts & audits tab.
      fireEvent.change(picker, { target: { value: "" } });
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Counts & audits" }));
      const countsList = await screen.findByRole("list", { name: "Stock counts" });
      expect(within(countsList).getByText(north.name)).toBeInTheDocument();
      fireEvent.click(within(countsList).getByRole("button", { name: "View details" }));
      const countLines = await screen.findByRole("list", { name: "Count lines" });
      expect(within(countLines).getByText(paper.name)).toBeInTheDocument();

      const auditsList = await screen.findByRole("list", { name: "Asset audits" });
      fireEvent.click(within(auditsList).getByRole("button", { name: "View details" }));
      const auditLines = await screen.findByRole("list", { name: "Audit lines" });
      expect(
        within(auditLines).getByText(`${projector.tag} — ${projector.name}`),
      ).toBeInTheDocument();
      expect(within(auditLines).getByText("Moved")).toBeInTheDocument();
      expect(
        within(auditLines).getByText(`Found at: ${auditLine.foundLocationText}`),
      ).toBeInTheDocument();

      expect(requestedUrls.some((url) => url.includes("/stock-reorder-suggestions"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/asset-depreciations"))).toBe(false);
      expect(document.title).not.toContain(paper.name);
      expect(document.title).not.toContain(projector.tag);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows AI reorder suggestions with the human-decision label to a Riverside admin", async () => {
    const south = mockDb.inventoryStores.find(
      (row) => row.tenantId === tenant && row.code === "SOUTH",
    )!;
    const suggestion = mockDb.stockReorderSuggestions.find((row) => row.tenantId === tenant)!;

    const { router } = renderApp(route, {
      as: persona(tenant, "admin"),
      modules: MODULES,
    });

    const suggestionsList = await screen.findByRole("list", { name: "Reorder suggestions" });
    expect(within(suggestionsList).getByText(aiLabel)).toBeInTheDocument();
    expect(within(suggestionsList).getByText("Accepted")).toBeInTheDocument();
    expect(within(suggestionsList).getByText(suggestion.reasons[0]!)).toBeInTheDocument();

    // Filtering to South Supply Store shows the empty state for reorder suggestions.
    const picker = await screen.findByRole("combobox", { name: "Store" });
    fireEvent.change(picker, { target: { value: south.id } });
    expect(await screen.findByText("No reorder suggestions right now.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
  });

  it.each(["guardian", "learner"] as const)(
    "hides the menu entry and blocks the inventory route for a Riverside %s",
    async (role) => {
      const user = persona(tenant, role);
      const home = renderApp("/", { as: user, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      expect(
        within(nav).queryByRole("link", { name: "Inventory & assets" }),
      ).not.toBeInTheDocument();
      home.unmount();

      renderApp(route, { as: user, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    },
  );

  it("shows cached stock levels with the offline note when offline", async () => {
    const teacher = persona(tenant, "teacher");
    const paper = mockDb.stockItems.find((row) => row.tenantId === tenant)!;
    const north = mockDb.inventoryStores.find(
      (row) => row.tenantId === tenant && row.code === "NORTH",
    )!;
    const db = freshDb();

    const initial = renderApp(route, { as: teacher, modules: MODULES, db });
    const levelsList = await screen.findByRole("list", { name: "Stock levels" });
    expect(within(levelsList).getAllByText(paper.name)).toHaveLength(2);

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: teacher.tenantId, userId: teacher.userId },
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((query) => query.queryKey.includes("stock-levels"))).toBe(true);
        expect(queries.some((query) => query.queryKey.includes("stock-items"))).toBe(true);
        expect(queries.some((query) => query.queryKey.includes("inventory-stores"))).toBe(true);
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
      const cachedLevels = await screen.findByRole("list", { name: "Stock levels" });
      expect(within(cachedLevels).getAllByText(paper.name)).toHaveLength(2);
      expect(within(cachedLevels).getByText(`Store: ${north.name}`)).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
