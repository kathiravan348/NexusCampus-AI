import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

it("shows what is not ready with a way to it, and prints the promotion list by class", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
  renderApp("/rollover", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
  const panel = await screen.findByRole(
    "region",
    { name: "Ready for the next year?" },
    { timeout: 5000 },
  );
  expect(within(panel).getAllByRole("listitem")).toHaveLength(14);
  const open = within(panel).getAllByRole("link");
  expect(open.length).toBeGreaterThan(0);

  const list = await screen.findByRole("group", { name: "Promotion list" });
  fireEvent.click(within(list).getByRole("button", { name: "Print or save as PDF" }));
  await waitFor(() => expect(print).toHaveBeenCalled());
  await waitFor(() =>
    expect(mockDb.auditEvents.some((row) => row.action === "m86.rolloverRun.listPrinted")).toBe(
      true,
    ),
  );
  print.mockRestore();
});
