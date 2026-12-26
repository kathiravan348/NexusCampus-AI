import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
afterEach(() => resetMockDb());
it("lets a manager choose sources and warns about one that is not registered", async () => {
  renderApp("/campus/transport", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Vehicles" }, { timeout: 10000 }));
  fireEvent.click((await screen.findAllByRole("button", { name: "Bus position" }))[0]!);
  const backup = await screen.findByLabelText("Backup source");
  expect(screen.getByText(/Fitted tracker is not registered yet/)).toBeVisible();
  fireEvent.change(backup, { target: { value: "tracker" } });
  expect(screen.getByText("Choose two different sources.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(backup, { target: { value: "driver" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Position sources saved")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Certificate of: Fitted tracker"), {
    target: { value: "-----BEGIN EC PRIVATE KEY-----" },
  });
  expect(screen.getByText("This is not one public certificate.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Register: Fitted tracker" })).toBeDisabled();
}, 20000);
