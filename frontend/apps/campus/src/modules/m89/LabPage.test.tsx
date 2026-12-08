import { mockDb, TENANT } from "@nexus/mocks";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/labs";
const title = "Labs, workshops & equipment";

describe("LabPage (M89)", () => {
  it("shows each safety list and the practical tab to a Northbridge teacher", async () => {
    const risk = mockDb.labRiskChecks.find((row) => row.tenantId === tenant)!;
    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });

    expect(await screen.findByRole("heading", { name: title, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    const logs = await screen.findByRole("list", { name: "Safety log" });
    expect(within(logs).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(within(logs).getAllByText(/Logged at:/).length).toBeGreaterThan(0);
    const risks = await screen.findByRole("list", { name: "Room risk checks" });
    expect(within(risks).getByText(risk.sessionLabel)).toBeInTheDocument();
    expect(within(risks).getAllByText(/Room:/).length).toBeGreaterThan(0);
    const calibrations = await screen.findByRole("list", { name: "Equipment calibrations" });
    expect(within(calibrations).getAllByText(/Asset:/).length).toBeGreaterThan(0);
    expect(await screen.findByRole("tab", { name: "Practical sign-off" })).toBeInTheDocument();
  });

  it("keeps competency and safety reads available to staff with lab read access only", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId !== tenant) continue;
      mockDb.roles[index] = {
        ...role,
        permissions: role.permissions.filter(
          (permission) => permission !== "m89.signoff.record" && permission !== "m89.lab.manage",
        ),
      };
    }
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      expect(await screen.findByRole("list", { name: "Competencies" })).toBeInTheDocument();
      expect(await screen.findByRole("list", { name: "Safety log" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Practical sign-off" })).not.toBeInTheDocument();
      expect(
        fetch.mock.calls.some(([input]) => {
          const url = input instanceof Request ? input.url : String(input);
          return /\/practical-(log-entries|progress)/.test(url);
        }),
      ).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)("blocks the menu and route for a %s", async (role) => {
    const as = persona(tenant, role);
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });
});
