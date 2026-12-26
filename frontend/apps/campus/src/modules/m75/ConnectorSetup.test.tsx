import { TENANT, resetMockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
afterEach(() => resetMockDb());
async function draft(kind: string) {
  renderApp("/integrations", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Connections" }, { timeout: 5000 }));
  fireEvent.click(await screen.findByRole("button", { name: "Add a service" }));
  const box = within(await screen.findByRole("dialog"));
  fireEvent.change(box.getByLabelText("Kind of service"), { target: { value: kind } });
  fireEvent.change(box.getByLabelText("Name"), { target: { value: "Sample link" } });
  fireEvent.click(box.getByRole("button", { name: "Add a service" }));
  return within((await screen.findByRole("heading", { name: "Sample link" })).closest("li")!);
}
it("requires the current settings to pass before enabling", async () => {
  const card = await draft("oneroster");
  const button = await card.findByRole("button", { name: "Enable service" });
  expect(button).toBeDisabled();
  const minutes = card.getByLabelText(/Warn after/);
  fireEvent.change(minutes, { target: { value: "20" } });
  fireEvent.click(card.getByRole("button", { name: "Test with sample data" }));
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.change(minutes, { target: { value: "30" } });
  expect(button).toBeDisabled();
  fireEvent.click(card.getByRole("button", { name: "Test with sample data" }));
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(await card.findByRole("button", { name: "Disconnect" })).toBeVisible();
});
it("labels each missing messaging adapter and never enables it", async () => {
  const card = await draft("messaging_gateway");
  expect(await card.findAllByText(/no adapter installed/)).toHaveLength(3);
  expect(card.queryByRole("button", { name: "Enable service" })).toBeNull();
});
