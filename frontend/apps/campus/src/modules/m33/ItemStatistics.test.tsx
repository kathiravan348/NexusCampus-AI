import { ONLINE_TEST, QUESTION_ITEM, TENANT, USER, mockDb, type DemoPersona } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ItemStatistics } from "./ItemStatistics";

function renderItemStats(testId: string, who: DemoPersona) {
  signInAs(who);
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <div data-testid="stats-slot">
        <ItemStatistics testId={testId} />
      </div>
    </AppProviders>,
  );
}

describe("ItemStatistics (M33)", () => {
  it("renders table with caption, facility percentage, discrimination and dash", async () => {
    const seed = mockDb.itemStatistics.find((row) => row.testId === ONLINE_TEST.rvFracQuiz)!;
    mockDb.itemStatistics.push({
      ...seed,
      itemId: QUESTION_ITEM.rvFracTf,
      facilityBps: 8750,
      discrimination: null,
    });

    const amira: DemoPersona = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
    renderItemStats(ONLINE_TEST.rvFracQuiz, amira);

    expect(
      await screen.findByRole("heading", { level: 3, name: "Item statistics" }),
    ).toBeInTheDocument();
    const table = await screen.findByRole("table");
    expect(table.querySelector("caption")).toHaveTextContent(
      /Facility is the percentage.*Discrimination shows/i,
    );
    expect(within(table).getByRole("columnheader", { name: "Item" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Responses" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Facility" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Discrimination" })).toBeInTheDocument();

    const firstRow = within(table).getByText(QUESTION_ITEM.rvFracChoice).closest("tr")!;
    expect(within(firstRow).getByText("24")).toBeInTheDocument();
    expect(within(firstRow).getByText("75%")).toBeInTheDocument();
    expect(within(firstRow).getByText("0.42")).toBeInTheDocument();

    const secondRow = within(table).getByText(QUESTION_ITEM.rvFracTf).closest("tr")!;
    expect(within(secondRow).getByText("24")).toBeInTheDocument();
    expect(within(secondRow).getByText("87.5%")).toBeInTheDocument();
    expect(within(secondRow).getByText("—")).toBeInTheDocument();
  });

  it("hides the section when the viewer receives 403 forbidden", async () => {
    renderItemStats(ONLINE_TEST.nbCsMidterm, persona(TENANT.northbridge, "learner"));

    await waitFor(() => {
      expect(screen.getByTestId("stats-slot")).toBeEmptyDOMElement();
    });
    expect(
      screen.queryByRole("heading", { level: 3, name: "Item statistics" }),
    ).not.toBeInTheDocument();
  });

  it("shows an empty state when no statistics exist and retries on server error", async () => {
    const priya: DemoPersona = { ...persona(TENANT.harmony, "teacher"), userId: USER.hmPriya };
    const emptyView = renderItemStats(ONLINE_TEST.hmTheoryCheck, priya);
    expect(await screen.findByText("No item statistics yet")).toBeInTheDocument();
    emptyView.unmount();

    server.use(
      http.get(
        "*/api/v1/online-tests/:id/item-statistics",
        () => HttpResponse.json({ error: { code: "internal", message: "fail" } }, { status: 500 }),
        { once: true },
      ),
    );
    const amira: DemoPersona = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
    renderItemStats(ONLINE_TEST.rvFracQuiz, amira);
    expect(await screen.findByText("Item statistics could not be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(QUESTION_ITEM.rvFracChoice)).toBeInTheDocument();
  });
});
