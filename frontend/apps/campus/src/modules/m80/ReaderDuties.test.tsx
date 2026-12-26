import { TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
it("shows Reader duty for authorised staff", async () => {
  renderApp("/smart-campus", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Reader duty" }, { timeout: 5000 }));
  expect(await screen.findByText(/No attendance readers/, {}, { timeout: 5000 })).toBeVisible();
});
