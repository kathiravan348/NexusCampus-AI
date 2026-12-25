import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
afterEach(() => resetMockDb());
it("shows an empty duty list until assigned and loads the manager picker", async () => {
  renderApp("/campus/transport", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
  fireEvent.mouseDown(
    await screen.findByRole("tab", { name: "My bus duties" }, { timeout: 10000 }),
  );
  expect(await screen.findByText("No bus duties today")).toBeVisible();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
  const buttons = await screen.findAllByRole("button", { name: "Assign attendance" });
  fireEvent.click(buttons[0]!);
  expect(await screen.findByLabelText("Attendance taker")).toBeVisible();
}, 20000);
