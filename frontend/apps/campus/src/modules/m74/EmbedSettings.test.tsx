import { BI_DASHBOARD, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const embed = () => mockDb.dashboards.find((row) => row.id === BI_DASHBOARD.rv)!.embed;

afterEach(() => {
  resetMockDb();
});

describe("Websites of a dashboard (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("saves full secure addresses only, and turns embedding off", async () => {
    // Makes the administrator the owner of the demo dashboard.
    const mine = mockDb.reportSchedules[0]!.recipientStaffProfileIds[1]!;
    mockDb.dashboards = mockDb.dashboards.map((row) =>
      row.id === BI_DASHBOARD.rv ? { ...row, ownerStaffProfileId: mine } : row,
    );
    renderApp("/reports", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Dashboards" }, T));
    const open = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Websites" }, T));
      return within(
        await screen.findByRole("dialog", { name: "Websites that may show this dashboard" }, T),
      );
    };
    let box = await open();
    const type = (value: string) =>
      fireEvent.change(box.getByRole("textbox", { name: "Addresses" }), { target: { value } });
    expect(box.getByRole("textbox")).toHaveValue("https://riverside.example");
    type("http://a.example");
    expect(box.getByRole("alert")).toBeVisible();
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    type(" https://a.example \n\nhttps://b.example");
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.", {}, T)).toBeVisible();
    expect(embed().allowedOrigins).toEqual(["https://a.example", "https://b.example"]);

    box = await open();
    type("");
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("Saved. No other website shows this dashboard.", {}, T),
    ).toBeVisible();
    expect(embed().enabled).toBe(false);
  });
});
