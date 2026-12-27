import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

it("prints only the requested contact list and clears the paper", async () => {
  renderApp("/families", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  let paper = "";
  const print = vi.spyOn(window, "print").mockImplementation(() => {
    paper = document.querySelector(".family-paper")?.textContent ?? "";
  });
  try {
    const buttons = await screen.findAllByRole("button", { name: "Print contact list" });
    fireEvent.click(buttons[0]!);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(paper).toContain("Emergency contacts");
    expect(paper).toContain("Confidential");
    expect(document.body).not.toHaveClass("printing-paper");
    expect(paper).not.toContain("Lift restriction");
    await waitFor(() => expect(document.querySelector(".family-paper")).toBeNull());
  } finally {
    print.mockRestore();
  }
});
it("opens family forms and saves a named household", async () => {
  renderApp("/families", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  for (const name of [
    "Add guardian",
    "Add pickup person",
    "Lift restriction",
    "End",
    "Add family",
  ]) {
    const buttons = await screen.findAllByRole("button", { name });
    fireEvent.click(buttons[0]!);
    const modal = within(await screen.findByRole("dialog"));
    if (name === "Add family") {
      fireEvent.change(modal.getByRole("textbox", { name: /Family name/ }), {
        target: { value: "Test family" },
      });
      const learners = within(await modal.findByRole("group", { name: "Pupil" }));
      fireEvent.click((await learners.findAllByRole("checkbox"))[0]!);
      fireEvent.click(modal.getByRole("button", { name: "Save" }));
      await waitFor(() =>
        expect(mockDb.households.some((r) => r.name === "Test family")).toBe(true),
      );
    } else fireEvent.click(modal.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
}, 20000);
