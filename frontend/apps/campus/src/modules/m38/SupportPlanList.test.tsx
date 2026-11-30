import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SupportPlanList } from "./SupportPlanList";

function renderList(plans: Parameters<typeof SupportPlanList>[0]["plans"]) {
  signInAs(persona(TENANT.riverside, "admin"));
  const onOpen = vi.fn();
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SupportPlanList plans={plans} onOpen={onOpen} />
    </AppProviders>,
  );
  return onOpen;
}

describe("SupportPlanList", () => {
  it("lists learner, plan kind, status and dates, and opens a plan", async () => {
    const plans = mockDb.supportPlans.filter((p) => p.tenantId === TENANT.riverside);
    const onOpen = renderList(plans);
    const list = await screen.findByRole("list", { name: "Support plans" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(plans.length);
    expect(screen.getByText("Individual education plan")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Started 3 Sept 2026 · Review 15 Oct 2026")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Open plan" })[0]!);
    expect(onOpen).toHaveBeenCalledWith(plans[0]!.id);
    for (const plan of plans) expect(screen.queryByText(plan.needsSummary)).not.toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    renderList([]);
    expect(await screen.findByText("No support plans to show.")).toBeInTheDocument();
  });
});
