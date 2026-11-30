import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { InterventionList } from "./InterventionList";

function renderList(learnerId: string, tenant: string, manage: boolean) {
  signInAs(persona(tenant, "admin"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <InterventionList learnerId={learnerId} manage={manage} />
    </AppProviders>,
  );
}

describe("InterventionList", () => {
  it("shows update controls only on open interventions for a manager", async () => {
    const rows = mockDb.interventions.filter(
      (i) => i.learnerId === mockDb.interventions[0]!.learnerId,
    );
    const first = rows[0]!;
    renderList(first.learnerId, first.tenantId, true);
    for (const row of rows) {
      const item = (await screen.findByText(row.title)).closest("li")!;
      const closed = row.status === "completed" || row.status === "cancelled";
      expect(within(item).queryByRole("button", { name: "Update" }) === null).toBe(closed);
    }
  });

  it("shows no update controls without management", async () => {
    const first = mockDb.interventions[0]!;
    renderList(first.learnerId, first.tenantId, false);
    expect(await screen.findByText(first.title)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    const learner = mockDb.learners.find(
      (l) =>
        l.tenantId === TENANT.northbridge &&
        !mockDb.interventions.some((i) => i.learnerId === l.id),
    )!;
    renderList(learner.id, TENANT.northbridge, true);
    expect(await screen.findByText("No interventions yet.")).toBeInTheDocument();
  });
});
