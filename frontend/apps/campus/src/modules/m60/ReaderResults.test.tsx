import { TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
it("shows Reader results for authorised staff", async () => {
  renderApp("/campus/visitors", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(
    await screen.findByRole("tab", { name: "Reader results" }, { timeout: 5000 }),
  );
  expect(
    await screen.findByText(/A scan never authorises pickup/, {}, { timeout: 5000 }),
  ).toBeVisible();
});
