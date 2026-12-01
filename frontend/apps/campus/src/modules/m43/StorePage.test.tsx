import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/store";

describe("StorePage", () => {
  it("shows an Apex admin AI-drafted products, order totals and affiliates", async () => {
    renderApp(route, { as: persona(TENANT.apex, "admin"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Online store" }),
    ).toBeInTheDocument();
    const products = await screen.findByRole("list", { name: "Products" });
    const draft = within(products).getByText("Algebra Revision Sprint").closest("li")!;
    expect(within(draft).getByText("AI-drafted copy")).toBeInTheDocument();
    expect(within(draft).getByText("Draft")).toBeInTheDocument();
    const pass = within(products).getByText("Apex Monthly Pass").closest("li")!;
    expect(within(pass).getByText("Billed every month · 7 days free trial")).toBeInTheDocument();
    expect(within(pass).getByText(/^Published by /)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const fulfilled = mockDb.storeOrders.find((row) => row.status === "fulfilled")!;
    const orders = await screen.findByRole("list", { name: "Orders" });
    const row = within(orders).getByText("Fulfilled").closest("li")!;
    expect(within(row).getByText(`Buyer: ${fulfilled.buyerEmail}`)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Show details" }));
    expect(await within(row).findByText("Coupon APEX10")).toBeInTheDocument();
    const total = within(row).getByText("Total").nextElementSibling!;
    expect(total).toHaveTextContent(/1,593\.00/);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Affiliates" }));
    const affiliates = await screen.findByRole("list", { name: "Affiliates" });
    expect(within(affiliates).getByText("Chennai STEM Circle")).toBeInTheDocument();
    expect(within(affiliates).getByText(/p•••@stem\.test$/)).toBeInTheDocument();
    expect(
      within(affiliates).getByRole("list", { name: "Sales through this affiliate" }),
    ).toBeInTheDocument();
  });

  it("masks buyer e-mails and hides affiliates from a Harmony teacher", async () => {
    renderApp(route, { as: persona(TENANT.harmony, "teacher"), modules: MODULES });
    await screen.findByRole("list", { name: "Products" });
    expect(screen.getByRole("tab", { name: "Subscriptions" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Affiliates" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Orders" }));
    const orders = await screen.findByRole("list", { name: "Orders" });
    expect(within(orders).getAllByText(/^Buyer: .•••@/)).toHaveLength(3);
    for (const order of mockDb.storeOrders.filter((row) => row.tenantId === TENANT.harmony))
      expect(screen.queryByText(order.buyerEmail, { exact: false })).not.toBeInTheDocument();
  });

  it.each(["guardian", "learner"] as const)("gives an Apex %s no access", async (role) => {
    renderApp(route, { as: persona(TENANT.apex, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Online store" })).not.toBeInTheDocument();
  });

  it("is not offered to an institution without M43", async () => {
    renderApp("/", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findAllByRole("link")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Online store" })).not.toBeInTheDocument();
  });

  it("keeps cached products readable offline (L2)", async () => {
    const who = persona(TENANT.harmony, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Piano Starter Bundle")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("store-products"),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    original.unmount();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      expect(await screen.findByText("Piano Starter Bundle")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
