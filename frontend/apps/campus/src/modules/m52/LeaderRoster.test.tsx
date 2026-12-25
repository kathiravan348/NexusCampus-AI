import { resetMockDb, TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
afterEach(() => resetMockDb());
it("never opens another bus for an unassigned student", async () => {
  const as = persona(TENANT.northbridge, "learner");
  const role = mockDb.roles.find((r) => r.id === "role-nb-learner")!;
  role.permissions = ["m52.leader.mark"];
  renderApp("/campus/transport", { as, modules: MODULES });
  expect(await screen.findByText("No active student list", {}, { timeout: 10000 })).toBeVisible();
  expect(screen.queryByRole("tab", { name: "Trips" })).toBeNull();
}, 20000);
it("shows the trip leader picker to a manager", async () => {
  renderApp("/campus/transport", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Trips" }, { timeout: 10000 }));
  const buttons = await screen.findAllByRole("button", { name: "Student bus leader" });
  fireEvent.click(buttons[0]!);
  expect(await screen.findByLabelText("Student bus leader")).toBeVisible();
}, 20000);
