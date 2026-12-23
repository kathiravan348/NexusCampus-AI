import { mockDb, resetMockDb, ROYALTY_STATEMENT, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const openFranchise = async () => {
  renderApp("/operations/group", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Franchise" }, T));
  await screen.findByRole("list", { name: "Agreements" }, T);
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));

afterEach(() => {
  resetMockDb();
});

describe("Royalty statement actions (M73)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M73")?.load();
  }, 20_000);

  it("issues a draft after asking, naming the amount", async () => {
    await openFranchise();
    fireEvent.click(screen.getByRole("button", { name: "Issue" }));
    const box = await dialog("Issue this statement?");
    expect(box.getByText(/£250\.00/)).toBeVisible();
    fireEvent.click(box.getByRole("button", { name: "Issue" }));
    expect(await screen.findByText("The statement is issued.", {}, T)).toBeVisible();
    expect(mockDb.royaltyStatements.find((row) => row.id === ROYALTY_STATEMENT.draft)?.status).toBe(
      "issued",
    );
    expect(screen.queryByRole("button", { name: "Issue" })).not.toBeInTheDocument();
  });

  it("replaces only the newest sent statement, by a new one", async () => {
    await openFranchise();
    const before = mockDb.royaltyStatements;
    // Not the paid one, not the one already replaced, not the fixed monthly draft.
    const buttons = screen.getAllByRole("button", { name: "Correct" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    const box = await dialog("Correct this statement");
    const field = box.getByRole("textbox", { name: "Fees in this period (GBP)" });
    const send = box.getByRole("button", { name: "Correct" });
    expect(field).toHaveValue("6050.05");
    expect(send).toBeDisabled();
    fireEvent.change(field, { target: { value: "6,000" } });
    expect(box.getByText(/^Enter an amount/)).toBeVisible();
    expect(send).toBeDisabled();
    fireEvent.change(field, { target: { value: "6000" } });
    expect(box.getByText(/£210\.00/)).toBeVisible();
    fireEvent.click(send);
    expect(await screen.findByText(/^A new statement replaces/, {}, T)).toBeVisible();
    expect(mockDb.royaltyStatements.slice(0, before.length)).toEqual(before);
    expect(mockDb.royaltyStatements.at(-1)).toMatchObject({
      baseMinor: 600_000,
      royaltyMinor: 21_000,
      status: "issued",
      correctsStatementId: ROYALTY_STATEMENT.correction,
    });
  });
});
