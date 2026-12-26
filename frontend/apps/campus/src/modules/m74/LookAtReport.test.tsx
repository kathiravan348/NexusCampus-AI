import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const NAME = "Fees by day";

async function openCard() {
  const first = mockDb.reportDefinitions.find(
    (row) => row.tenantId === TENANT.riverside && row.datasetCode === "fee_collections",
  )!;
  mockDb.reportDefinitions = mockDb.reportDefinitions.map((row) =>
    row.id === first.id
      ? {
          ...row,
          name: NAME,
          columns: ["date"],
          groupBy: ["date"],
          aggregates: [{ field: "collectedMinor", fn: "sum" }],
          filters: [{ field: "date", op: "between", value: ["2026-12-03", "2026-12-04"] }],
          sort: [{ field: "date", direction: "asc" }],
        }
      : row,
  );
  renderApp("/reports", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Reports" }, T));
  const list = within(await screen.findByRole("list", { name: "Reports" }, T));
  return within(list.getByRole("heading", { name: NAME }).closest("li")!);
}

afterEach(() => {
  resetMockDb();
});

describe("Looking at a report (NEX-859)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("compares with the days before and opens the rows behind a number", async () => {
    const card = await openCard();
    fireEvent.click(await card.findByRole("checkbox", { name: "Compare with the days before" }, T));
    fireEvent.click(card.getByRole("button", { name: "Show results" }));
    const table = within(await card.findByRole("region", { name: `Results: ${NAME}` }, T));
    // 3 December: £125.50 + £251 + 2 × £30. 1 December: the same with 2 × £10.
    const cells = table.getAllByRole("row")[1]!;
    expect(cells).toHaveTextContent("£436.50");
    expect(cells).toHaveTextContent("£396.50");
    expect(cells).toHaveTextContent("+£40.00");
    expect(card.getByRole("img", { name: new RegExp(NAME) })).toBeInTheDocument();

    const runs = mockDb.reportRuns.length;
    fireEvent.click(table.getByRole("button", { name: "£436.50: open the rows behind it" }));
    const rows = within(await card.findByRole("region", { name: /Results: Rows behind/ }, T));
    expect(rows.getAllByRole("row")).toHaveLength(3);
    expect(rows.getByRole("cell", { name: "£155.50" })).toBeVisible();
    expect(rows.getByRole("cell", { name: "£281.00" })).toBeVisible();
    expect(mockDb.reportRuns).toHaveLength(runs + 1);
    fireEvent.click(card.getByRole("button", { name: "Close the rows" }));
    expect(card.queryByRole("region", { name: /Rows behind/ })).not.toBeInTheDocument();
  });

  it("puts days together by month and says that the month is not complete", async () => {
    const card = await openCard();
    fireEvent.change(await card.findByRole("combobox", { name: "Put dates together" }, T), {
      target: { value: "month" },
    });
    fireEvent.click(card.getByRole("button", { name: "Show results" }));
    const table = within(await card.findByRole("region", { name: `Results: ${NAME}` }, T));
    expect(table.getAllByRole("row")).toHaveLength(2);
    expect(table.getByRole("cell", { name: /December 2026.*Not complete/ })).toBeVisible();
  });
});
