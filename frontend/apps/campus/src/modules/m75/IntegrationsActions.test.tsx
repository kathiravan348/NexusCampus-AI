import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const start = async (tab: string) => {
  renderApp("/integrations", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: ReturnType<typeof within>, name: string) =>
  fireEvent.click(box.getByRole("button", { name }));
/** Copies and closes the secret, and returns it. */
async function takeSecret() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const box = await dialog("Copy this secret now");
  const secret = (box.getByRole("textbox", { name: "Secret" }) as HTMLInputElement).value;
  press(box, "Copy");
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(secret));
  press(box, "I have saved it");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Copy this secret now" })).not.toBeInTheDocument(),
  );
  expect(document.body.innerHTML).not.toContain(secret);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(secret);
  return secret;
}

afterEach(() => {
  resetMockDb();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("Integrations actions (M75)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M75")?.load();
  }, 20_000);

  it("makes an API client, shows its secret once, and revokes it after asking", async () => {
    const clients = await start("API clients");
    fireEvent.click(screen.getByRole("button", { name: "New API client" }));
    const box = await dialog("New API client");
    fireEvent.change(box.getByLabelText("Name of the program"), { target: { value: "Reader" } });
    expect(box.getByRole("button", { name: "New API client" })).toBeDisabled();
    fireEvent.change(await box.findByLabelText("Find a right", {}, T), {
      target: { value: "m01.institution.read" },
    });
    fireEvent.click(box.getByRole("checkbox"));
    press(box, "New API client");
    const secret = await takeSecret();
    const card = within(
      (await clients.findByRole("heading", { name: "Reader" }, T)).closest("li")!,
    );
    expect(card.getByText(new RegExp(`Secret ends in ${secret.slice(-4)}`))).toBeVisible();

    press(card, "New secret");
    press(await dialog("Make a new secret?"), "New secret");
    expect(await takeSecret()).not.toBe(secret);
    press(card, "Revoke");
    press(await dialog("Revoke this API client?"), "Revoke");
    expect(await card.findByText("Revoked", {}, T)).toBeVisible();
    expect(card.queryByRole("button")).not.toBeInTheDocument();
  });

  it("makes a webhook for a public address only, and shows just its host", async () => {
    const webhooks = await start("Webhooks");
    fireEvent.click(screen.getByRole("button", { name: "New webhook" }));
    const box = await dialog("New webhook");
    const address = (value: string) =>
      fireEvent.change(box.getByLabelText("Address"), { target: { value } });
    fireEvent.click(box.getByRole("checkbox", { name: "Attendance is taken" }));
    address("https://10.0.0.8/in");
    expect(box.getByRole("alert")).toBeVisible();
    expect(box.getByRole("button", { name: "New webhook" })).toBeDisabled();
    address("https://new.riverside.example/in?key=hidden-part");
    press(box, "New webhook");
    await takeSecret();
    const heading = await webhooks.findByRole("heading", { name: "new.riverside.example" }, T);
    expect(document.body.innerHTML).not.toContain("hidden-part");
    const card = within(heading.closest("li")!);
    press(card, "Pause");
    press(await dialog("Pause this webhook?"), "Pause");
    expect(await card.findByText("Paused", {}, T)).toBeVisible();
    press(card, "Delete");
    press(await dialog("Delete this webhook?"), "Delete");
    await waitFor(() => expect(heading).not.toBeInTheDocument(), T);
    expect(mockDb.webhookSubscriptions.some(({ url }) => url.includes("new."))).toBe(false);
  });
});
