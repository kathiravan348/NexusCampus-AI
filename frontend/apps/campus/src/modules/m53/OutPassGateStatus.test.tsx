import { TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;

async function openPasses(tenant: typeof TENANT.riverside | typeof TENANT.northbridge) {
  renderApp("/campus/hostel", { as: persona(tenant, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Out-passes" }, T));
  return within(await screen.findByRole("list", { name: "Out-passes" }, T));
}

describe("Out-pass gate status (M53)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M53")?.load();
  }, 20_000);

  it("shows gate times only when recorded and hides reasons on closed cards", async () => {
    const list = await openPasses(TENANT.riverside);
    const returned = within(list.getByText("Returned").closest("li")!);
    expect(returned.getByText(/^Left .+\d/)).toBeVisible();
    expect(returned.getByText(/^Returned .+\d/)).toBeVisible();
    const requested = within(list.getByText("Requested").closest("li")!);
    expect(requested.queryByText(/^Left |^Returned /)).not.toBeInTheDocument();
    expect(list.queryByText(/Family visit|Family weekend/)).not.toBeInTheDocument();
  });

  it("marks overdue passes and toggles the server status filter, closing details", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const list = await openPasses(TENANT.northbridge);
      const overdue = within(list.getByRole("listitem", { name: "Overdue" }));
      const out = within(list.getByText("Out").closest("li")!);
      expect(overdue.getByText(/^Left .+\d/)).toBeVisible();
      expect(overdue.getByText(/^Return was due .+\d/)).toHaveClass("text-danger-text");
      expect(out.getByText(/^Left .+\d/)).toBeVisible();
      expect(out.queryByText(/^Return was due /)).not.toBeInTheDocument();
      expect(
        list.queryByText(/Family visit|Personal appointment|Family weekend/),
      ).not.toBeInTheDocument();
      fireEvent.click(overdue.getByRole("button", { name: "Show details" }));
      expect(overdue.getByText(/Family visit/)).toBeVisible();

      const toggle = screen.getByRole("button", { name: "Show overdue" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      await waitFor(() => {
        expect(
          fetch.mock.calls.some(([request]) => {
            const url = new URL(
              request instanceof Request ? request.url : String(request),
              location.origin,
            );
            return (
              url.pathname.endsWith("/out-passes") && url.searchParams.get("status") === "overdue"
            );
          }),
        ).toBe(true);
      }, T);
      const filtered = within(await screen.findByRole("list", { name: "Out-passes" }, T));
      expect(filtered.getAllByRole("listitem")).toHaveLength(1);
      expect(filtered.getByText("Overdue")).toBeVisible();
      expect(filtered.queryByText(/Family visit/)).not.toBeInTheDocument();

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      await waitFor(() => {
        expect(
          within(screen.getByRole("list", { name: "Out-passes" })).getAllByRole("listitem"),
        ).toHaveLength(3);
      }, T);
      expect(screen.queryByText(/Family visit/)).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
