import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/governance";
const title = "Governance & policies";
const T = { timeout: 5000 } as const;

function restrictTo(permissions: readonly string[]) {
  for (const [index, role] of mockDb.roles.entries()) {
    if (role.tenantId !== tenant) continue;
    mockDb.roles[index] = {
      ...role,
      permissions: [...role.permissions.filter((id) => !id.startsWith("m90.")), ...permissions],
    };
  }
}

describe("GovernancePage (M90)", () => {
  it("reads approved minutes without requesting drafts or AI summaries as a staff reader", async () => {
    restrictTo(["m90.policy.read", "m90.governance.read"]);
    const approved = mockDb.governanceMinutes.find(
      (row) => row.tenantId === tenant && row.status === "approved",
    )!;
    const meeting = mockDb.governanceMeetings.find((row) => row.id === approved.meetingId)!;
    mockDb.governanceMinutes.push({
      ...approved,
      id: "test-m90-hidden-draft",
      version: approved.version + 20,
      status: "draft",
      approvedByStaffProfileId: null,
      approvedAt: null,
    });
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Meetings" }, T));
      const heading = await screen.findByRole("heading", { name: meeting.title }, T);
      const row = within(heading.closest("li")!);
      fireEvent.click(row.getByRole("button", { name: "View details" }));
      const list = await row.findByRole("list", { name: "Minutes" }, T);
      expect(await within(list).findByText("Approved", {}, T)).toBeVisible();
      expect(within(list).queryByText("Draft")).not.toBeInTheDocument();
      expect(within(list).queryByText("AI suggestion — a person decides")).not.toBeInTheDocument();
      expect(
        within(list).queryByRole("button", { name: "Approve minutes" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Schedule meeting" })).not.toBeInTheDocument();
      expect(
        fetch.mock.calls.some(([request]) => {
          const url = request instanceof Request ? request.url : String(request);
          return url.includes("/governance-minutes-ai-summaries");
        }),
      ).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows a guardian only policies and never requests governance meetings", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "guardian"), modules: MODULES });
      const tabs = await screen.findByRole("tablist", { name: title }, T);
      expect(within(tabs).getAllByRole("tab")).toHaveLength(1);
      expect(within(tabs).getByRole("tab", { name: "Policies" })).toBeVisible();
      const policies = await screen.findByRole("list", { name: "Policies" }, T);
      expect(
        await within(policies).findAllByRole("list", { name: "Versions" }, T),
      ).not.toHaveLength(0);
      expect(within(policies).queryByRole("link")).not.toBeInTheDocument();
      expect(within(policies).queryByText("Draft")).not.toBeInTheDocument();
      expect(
        fetch.mock.calls.some(([request]) => {
          const url = request instanceof Request ? request.url : String(request);
          return url.includes("/governance-meetings");
        }),
      ).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("hides the menu item and denies the route without M90 permission", async () => {
    restrictTo([]);
    const as = persona(tenant, "teacher");
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" }, T);
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });
});
