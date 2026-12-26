import { TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
it("shows Attendance readers for authorised staff", async () => {
  renderApp("/smart-campus", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(
    await screen.findByRole("tab", { name: "Attendance readers" }, { timeout: 5000 }),
  );
  expect(await screen.findByText(/Choose an active reader/, {}, { timeout: 5000 })).toBeVisible();
});

it("saves a retention interval on new events", async () => {
  renderApp("/smart-campus", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  const days = await screen.findByLabelText("Days to keep visible", {}, { timeout: 5000 });
  fireEvent.change(days, { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("New events remain visible for 7 days.")).toBeVisible();
});
