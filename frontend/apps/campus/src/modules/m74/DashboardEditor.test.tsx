import { BI_REPORT, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const start = async (as: "admin" | "teacher") => {
  renderApp("/reports", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Dashboards" }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const last = () => mockDb.dashboards.at(-1)!;

afterEach(() => {
  resetMockDb();
});

describe("Making dashboards (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("makes a dashboard, draws its chart, and changes, shares and deletes it", async () => {
    await start("admin");
    const before = mockDb.dashboards.length;
    fireEvent.click(await screen.findByRole("button", { name: "New dashboard" }, T));
    const box = await dialog("New dashboard");
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(box.getByRole("textbox", { name: "Name of the dashboard" }), {
      target: { value: "Fees" },
    });
    fireEvent.click(box.getByRole("button", { name: "Add a report" }));
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    const card = within((await screen.findByRole("heading", { name: "Fees" }, T)).closest("li")!);
    expect(last()).toMatchObject({ name: "Fees", visibility: "private" });
    expect(last().tiles).toMatchObject([{ reportId: BI_REPORT.rvFees, chart: "bar", w: 6 }]);

    fireEvent.click(card.getByRole("button", { name: "Show results" }));
    expect(
      await card.findByRole("img", { name: /^Chart of Collections by fee head/ }, T),
    ).toBeVisible();
    expect(card.getByRole("table")).toBeVisible();

    fireEvent.click(card.getByRole("button", { name: "Edit" }));
    const edit = await dialog("Edit this dashboard");
    fireEvent.change(edit.getByRole("combobox", { name: "Show as" }), { target: { value: "kpi" } });
    fireEvent.click(edit.getByRole("checkbox", { name: "Full width" }));
    fireEvent.click(edit.getByRole("button", { name: "Save" }));
    expect(await card.findByText("Saved.", {}, T)).toBeVisible();
    expect(last().tiles).toMatchObject([{ chart: "kpi", w: 12 }]);

    fireEvent.click(card.getByRole("button", { name: "Share" }));
    const share = await dialog("Share this dashboard");
    fireEvent.click((await share.findAllByRole("checkbox", {}, T))[0]!);
    fireEvent.click(share.getByRole("button", { name: "Save" }));
    expect(await card.findByText("Shared.", {}, T)).toBeVisible();
    expect(last().sharedRoleIds).toHaveLength(1);

    fireEvent.click(card.getByRole("button", { name: "Delete" }));
    fireEvent.click(
      (await dialog("Delete this dashboard?")).getByRole("button", { name: "Delete" }),
    );
    await expect.poll(() => mockDb.dashboards.length, T).toBe(before);
  });

  it("offers a teacher without the right no change of their own dashboard", async () => {
    await start("teacher");
    const list = within(await screen.findByRole("list", { name: "Dashboards" }, T));
    expect(list.getByRole("heading", { name: "Operations overview" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "New dashboard" })).not.toBeInTheDocument();
    expect(list.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });
});
