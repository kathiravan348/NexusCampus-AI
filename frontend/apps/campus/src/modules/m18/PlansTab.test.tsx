import { TENANT, mockDb, resetMockDb } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { PlansTab } from "./PlansTab";

function renderPlans() {
  signInAs(persona(TENANT.riverside, "admin"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PlansTab />
    </AppProviders>,
  );
}

describe("PlansTab (M18)", () => {
  it("shows fee heads, plans, concessions and refunds without exposing reason text", async () => {
    const concession = mockDb.concessions.find((row) => row.tenantId === TENANT.riverside)!;
    const refund = mockDb.feeRefunds.find((row) => row.tenantId === TENANT.riverside)!;

    renderPlans();

    expect(await screen.findByText("Annual Standard Fee Plan")).toBeInTheDocument();
    expect(screen.getAllByText("Tuition fee").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Activity and lab fee").length).toBeGreaterThan(0);
    expect(screen.getByText("INST1")).toBeInTheDocument();
    expect(screen.getByText("INST2")).toBeInTheDocument();
    expect(screen.getAllByText("50%")).toHaveLength(2);

    expect(screen.getByText("Sibling")).toBeInTheDocument();
    expect(screen.getByText("Percentage")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();

    expect(screen.getByText("Requested")).toBeInTheDocument();
    expect(screen.getByText("£200.00")).toBeInTheDocument();

    expect(screen.queryByText(concession.reason)).not.toBeInTheDocument();
    expect(screen.queryByText(refund.reason)).not.toBeInTheDocument();
  });

  it("shows 25 concessions at a time, the newest first", async () => {
    const base = mockDb.concessions.find((row) => row.tenantId === TENANT.riverside)!;
    for (let n = 1; n <= 30; n += 1)
      mockDb.concessions.push({ ...base, id: `con-many-${n}`, mode: "percent", value: n * 100 });
    renderPlans();
    expect(await screen.findByText("30%")).toBeInTheDocument();
    expect(screen.queryByText("5%")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("5%")).toBeInTheDocument();
    resetMockDb();
  });
});
