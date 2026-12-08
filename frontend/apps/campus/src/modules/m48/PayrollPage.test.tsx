import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { createNexusQueryClient, PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp, signInAs } from "../../test/renderApp";
import { PayrollPage } from "./PayrollPage";

const route = "/people/payroll";

describe("PayrollPage (M48)", () => {
  it("shows a Riverside teacher only their own published payslips with lines and bank digits only in detail", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      const { router } = renderApp(route, {
        as: persona(TENANT.riverside, "teacher"),
        modules: MODULES,
      });

      expect(await screen.findByRole("heading", { level: 1, name: "Payroll" })).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );
      expect(screen.getByRole("tab", { name: "My payslips" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Pay runs" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Filings & bank files" })).not.toBeInTheDocument();

      const list = await screen.findByRole("list", { name: "My payslips" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
      const expectedNet = formatMoney(252_000, "GBP", "en-GB");
      expect(within(list).getByText(`Net pay: ${expectedNet}`)).toBeInTheDocument();

      // Lines and last 4 digits must stay hidden until the detail panel is opened
      expect(screen.queryByText("Basic pay")).not.toBeInTheDocument();
      expect(screen.queryByText("Demo withholding")).not.toBeInTheDocument();
      expect(screen.queryByText(/4202/)).not.toBeInTheDocument();

      fireEvent.click(within(list).getByRole("button", { name: "View details" }));
      expect(await screen.findByRole("heading", { name: "Payslip details" })).toBeInTheDocument();
      expect(screen.getByText("Basic pay")).toBeInTheDocument();
      expect(screen.getByText("Demo withholding")).toBeInTheDocument();
      expect(screen.getAllByText(formatMoney(280_000, "GBP", "en-GB"))).toHaveLength(2);
      expect(screen.getAllByText(formatMoney(28_000, "GBP", "en-GB"))).toHaveLength(2);
      expect(screen.getByText("31")).toBeInTheDocument();
      expect(screen.getByText("•••• 4202")).toBeInTheDocument();

      // V-7: no names, amounts, account digits or dates in URL, page title or logs
      expect(router.state.location.pathname).toBe(route);
      expect(router.state.location.search).toBe("");
      for (const secret of [expectedNet, "4202", "Tom", "2026"]) {
        expect(document.title).not.toContain(secret);
      }
      for (const spy of spies) {
        const calls = JSON.stringify(spy.mock.calls);
        for (const secret of [expectedNet, "4202", "Basic pay"]) {
          expect(calls).not.toContain(secret);
        }
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("hides M48 from Riverside guardian and learner in the menu and blocks the route", async () => {
    for (const role of ["guardian", "learner"] as const) {
      const user = persona(TENANT.riverside, role);
      const home = renderApp("/", { as: user, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      expect(within(nav).queryByRole("link", { name: "Payroll" })).not.toBeInTheDocument();
      home.unmount();

      const blocked = renderApp(route, { as: user, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
      blocked.unmount();
    }
  });

  it("shows Connect to see payroll offline with nothing rendered from memory and nothing persisted", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    signInAs(teacher);

    const view = render(
      <AppProviders
        db={db}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <PayrollPage />
      </AppProviders>,
    );

    const expectedNet = formatMoney(252_000, "GBP", "en-GB");
    expect(await screen.findByText(`Net pay: ${expectedNet}`)).toBeInTheDocument();

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: teacher.tenantId, userId: teacher.userId },
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((q) => JSON.stringify(q.queryKey).includes('"me"'))).toBe(true);
        expect(JSON.stringify(queries)).not.toContain("payslips");
        expect(JSON.stringify(queries)).not.toContain("pay-runs");
      },
      { timeout: 5000 },
    );

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(await screen.findByText("Connect to see payroll")).toBeInTheDocument();
      expect(screen.queryByText(`Net pay: ${expectedNet}`)).not.toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "My payslips" })).not.toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      view.unmount();
    }
  });

  it("blocks the L0 payroll route while offline after a prior online visit", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    const first = renderApp(route, { as: teacher, modules: MODULES, db });
    expect(await screen.findByRole("list", { name: "My payslips" })).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: teacher.tenantId, userId: teacher.userId },
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((q) => JSON.stringify(q.queryKey).includes('"me"'))).toBe(true);
        expect(queries.some((q) => JSON.stringify(q.queryKey).includes('"entitlements"'))).toBe(
          true,
        );
      },
      { timeout: 5000 },
    );
    first.unmount();

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(await screen.findByText("Needs a connection")).toBeInTheDocument();
      expect(screen.queryByText(/£/)).not.toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows empty states when no payslips or pay runs exist", async () => {
    const drop = <T extends { readonly tenantId: string }>(rows: T[]) => {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i]!.tenantId === TENANT.riverside) rows.splice(i, 1);
      }
    };
    drop(mockDb.payslips);
    drop(mockDb.payRuns);

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByText("No payslips yet")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pay runs" }));
    expect(await screen.findByText("No pay runs yet")).toBeInTheDocument();
  });

  it("shows Filings & bank files (filings only) for m48.filing.manage without m48.payroll.read", async () => {
    for (let i = 0; i < mockDb.roles.length; i += 1) {
      const role = mockDb.roles[i]!;
      if (role.tenantId === TENANT.riverside) {
        mockDb.roles[i] = {
          ...role,
          permissions: role.permissions.filter((p) => p !== "m48.payroll.read"),
        };
      }
    }

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "My payslips" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Pay runs" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Filings & bank files" }));
    const filings = await screen.findByRole("list", { name: "Statutory filings" });
    expect(within(filings).getByText("Monthly withholding")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Bank payment files" })).not.toBeInTheDocument();
  });
});
