import { mockDb, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LearningPathView } from "./LearningPathView";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const tenant = TENANT.riverside;
function openView() {
  const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });

  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LearningPathView spaceId={path.courseSpaceId} staff />
    </AppProviders>,
  );
  return path;
}
describe("LearningPathView", () => {
  it("orders adaptive steps, labels their status, and keeps locked steps inert", async () => {
    const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
    path.source = "adaptive";
    path.assignedByStaffProfileId = null;
    const step = path.steps[0]!;
    path.steps = [
      {
        ...step,
        id: "step-later",
        order: 2,
        status: "locked",
        reason: "Finish the practice first",
      },
      { ...step, order: 1, status: "available", reason: "Practise the prerequisite" },
    ];
    openView();
    const first = await screen.findByText("Practise the prerequisite");
    const list = first.closest("ol")!;
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Available");
    expect(rows[0]).toContainElement(first);
    expect(rows[1]).toHaveTextContent("Locked");
    expect(within(rows[1]!).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("AI")).toBeInTheDocument();
  });
});
