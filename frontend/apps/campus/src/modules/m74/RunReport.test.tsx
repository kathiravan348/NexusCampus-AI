import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const open = async (tab: string, as: "admin" | "teacher" = "admin") => {
  renderApp("/reports", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};

afterEach(() => {
  resetMockDb();
});

describe("Running a report (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("shows money in its currency, records the run and hides the rows again", async () => {
    const list = await open("Reports");
    const runs = mockDb.reportRuns.length;
    const card = within(
      list.getByRole("heading", { name: "Collections by fee head" }).closest("li")!,
    );
    fireEvent.click(await card.findByRole("button", { name: "Show results" }, T));
    const table = within(
      await card.findByRole("region", { name: "Results: Collections by fee head" }, T),
    );
    expect(table.getAllByRole("row")).toHaveLength(3);
    // 1 to 4 December: 4 × £125.50 + £10 + £20 + £30 + £40.
    expect(table.getByRole("cell", { name: "£602.00" })).toBeVisible();
    expect(mockDb.reportRuns).toHaveLength(runs + 1);
    fireEvent.click(card.getByRole("button", { name: "Hide results" }));
    expect(card.queryByRole("region")).not.toBeInTheDocument();
  });

  it("runs nothing on a dashboard until somebody asks", async () => {
    const runs = mockDb.reportRuns.length;
    const list = await open("Dashboards", "teacher");
    const [button] = await list.findAllByRole("button", { name: "Show results" }, T);
    expect(mockDb.reportRuns).toHaveLength(runs);
    fireEvent.click(button!);
    expect(await list.findByRole("table", {}, T)).toBeVisible();
    expect(mockDb.reportRuns).toHaveLength(runs + 1);
  });

  it("offers no results without the right to run", async () => {
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: role.permissions.filter((code) => code !== "m74.reports.run"),
    }));
    const list = await open("Reports");
    expect(list.getAllByRole("heading").length).toBeGreaterThan(0);
    expect(list.queryByRole("button", { name: "Show results" })).not.toBeInTheDocument();
  });
});
