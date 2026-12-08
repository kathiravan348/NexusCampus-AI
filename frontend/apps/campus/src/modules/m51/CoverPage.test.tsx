import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/cover";
const tenant = TENANT.northbridge;
const named = { name: "View details" };

describe("Substitute & cover (M51)", () => {
  it("shows a Northbridge admin requests, proposal reasons and weekly rules", async () => {
    const proposal = mockDb.coverProposals.find(
      (row) => row.tenantId === tenant && row.decision === "pending",
    )!;
    const request = mockDb.coverRequests.find((row) => row.id === proposal.coverRequestId)!;
    const load = mockDb.coverLoads.find((row) => row.tenantId === tenant)!;
    const { router } = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const date = await screen.findByLabelText("Cover date");
    fireEvent.change(date, { target: { value: request.date } });

    expect(await screen.findByRole("heading", { name: "Substitute & cover" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    const list = await screen.findByRole("list", { name: "Cover requests" });
    const requests = mockDb.coverRequests.filter(
      (row) => row.tenantId === tenant && row.date === request.date,
    );
    const buttons = await within(list).findAllByRole("button", named);
    fireEvent.click(buttons[requests.indexOf(request)]!);
    expect(await screen.findAllByText("AI suggestion — a person decides")).not.toHaveLength(0);
    expect(await screen.findAllByText(/^Rank /)).not.toHaveLength(0);
    const reasons = {
      free_period: "Has a free period at this time",
      same_subject: "Teaches the same subject",
      knows_class: "Already knows this class",
      low_cover_load: "Has a low cover workload",
      same_campus: "Works at the same campus",
    } as const;
    expect(await screen.findAllByText(reasons[proposal.reasons[0]!.code])).not.toHaveLength(0);

    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Load & rules" }));
    fireEvent.change(await screen.findByLabelText("Week starting"), {
      target: { value: load.weekStart },
    });
    expect(await screen.findByRole("heading", { name: "Fairness rules" })).toBeInTheDocument();
    expect(await screen.findAllByText(/Maximum cover periods per week/)).not.toHaveLength(0);
    expect(await screen.findAllByText(/cover periods? · .* min/)).not.toHaveLength(0);
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain(request.date);
  });

  it("shows a teacher requests and My cover without calling manager endpoints", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const request = mockDb.coverRequests.find((row) => row.tenantId === tenant)!;
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      fireEvent.change(await screen.findByLabelText("Cover date"), {
        target: { value: request.date },
      });
      fireEvent.click((await screen.findAllByRole("button", named))[0]!);
      expect(await screen.findByRole("heading", { name: "Cover assignments" })).toBeInTheDocument();
      expect(screen.queryByText(/a person decides/)).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Load & rules" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Fairness rules" })).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: /Notify|Accept|Override|Assign by hand|Cancel assignment/,
        }),
      ).not.toBeInTheDocument();

      fireEvent.mouseDown(await screen.findByRole("tab", { name: "My cover" }));
      expect(await screen.findByRole("tabpanel", { name: "My cover" })).toBeInTheDocument();
      const calls = fetch.mock.calls.map(([input]) =>
        input instanceof Request ? input.url : String(input),
      );
      expect(calls.some((url) => url.includes("/cover-requests"))).toBe(true);
      expect(calls.some((url) => /\/cover-(proposals|loads|fairness-rules)/.test(url))).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)("denies the menu and route to a %s", async (role) => {
    const as = persona(tenant, role);
    const home = renderApp("/", { as, modules: MODULES });
    const navigation = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(
      within(navigation).queryByRole("link", { name: "Substitute & cover" }),
    ).not.toBeInTheDocument();
    home.unmount();

    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });
});
