import { TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
it("reports synthetic duplicates and clears the result when the adapter changes", async () => {
  renderApp("/smart-campus", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Devices" }, { timeout: 5000 }));
  const adapter = await screen.findByLabelText("Device adapter");
  fireEvent.change(adapter, { target: { value: "attendance" } });
  fireEvent.change(screen.getByLabelText("Sample set"), { target: { value: "duplicate" } });
  fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
  expect(await screen.findByText(/2 accepted, 1 duplicate, 0 rejected/)).toBeVisible();
  fireEvent.change(adapter, { target: { value: "tracker" } });
  expect(screen.queryByText(/2 accepted/)).toBeNull();
});
