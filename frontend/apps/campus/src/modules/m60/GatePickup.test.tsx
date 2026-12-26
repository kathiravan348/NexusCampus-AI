import { TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/visitors";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

it("requires confirmation, then prevents a second release", async () => {
  renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate pickup" }, T));
  const buttons = await screen.findAllByRole("button", { name: "Verify collector" }, T);
  const row = buttons[0]!.closest("article")!;
  fireEvent.click(buttons[0]!);
  const dialog = await screen.findByRole("dialog");
  const confirm = within(dialog).getByRole("button", {
    name: "Identity checked, confirm handover",
  });
  expect(confirm).toBeDisabled();
  const select = within(dialog).getByLabelText("Guardian collecting") as HTMLSelectElement;
  fireEvent.change(select, { target: { value: select.options[1]!.value } });
  fireEvent.click(confirm);
  expect(await within(row).findByText(/Already collected/, {}, T)).toBeVisible();
  expect(await screen.findByText(/Handover recorded here/, {}, T)).toBeVisible();
  expect(within(row).queryByRole("button")).toBeNull();
});

it("queues only an attempted check offline", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const db = freshDb();
  try {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate pickup" }, T));
    await screen.findAllByRole("button", { name: "Verify collector" }, T);
    setOnline(online, false);
    expect(screen.queryByRole("button", { name: "Verify collector" })).toBeNull();
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Record attempted check only" }, T))[0]!,
    );
    expect(await screen.findByText(/Attempt saved/, {}, T)).toBeVisible();
    const queued = await db.outbox.toArray();
    expect(queued.map((x) => x.operation)).toEqual(["pickup.attempt"]);
    expect(queued[0]!.payload).not.toHaveProperty("guardianId");
    setOnline(online, true);
    await waitFor(async () => expect(await db.outbox.count()).toBe(0), T);
  } finally {
    online.mockRestore();
    act(() => window.dispatchEvent(new Event("online")));
  }
});
