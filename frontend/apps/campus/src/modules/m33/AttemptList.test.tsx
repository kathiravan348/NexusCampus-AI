import type { OnlineTest } from "@nexus/contracts";
import { ONLINE_TEST, TEST_ATTEMPT, TENANT, USER, mockDb, type DemoPersona } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { AttemptList } from "./AttemptList";

function renderAttemptList(test: OnlineTest, isStaff: boolean, who: DemoPersona) {
  signInAs(who);
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AttemptList test={test} isStaff={isStaff} />
    </AppProviders>,
  );
}

describe("AttemptList (M33)", () => {
  it("shows staff attempts with learner names without fetching response text", async () => {
    const responseCalls = vi.fn();
    server.use(
      http.get("*/api/v1/attempts/:id/responses", () => {
        responseCalls();
        return HttpResponse.json({ items: [], nextCursor: null });
      }),
    );

    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.nbCsMidterm)!;
    renderAttemptList(test, true, persona(TENANT.northbridge, "teacher"));

    const jordanName = await screen.findByText("Jordan Lee");
    const sofiaName = await screen.findByText("Sofia Gomez");
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    const jordanRow = jordanName.closest("li")!;
    expect(within(jordanRow).getByText("Attempt 1")).toBeInTheDocument();
    expect(within(jordanRow).getByText("Marked")).toBeInTheDocument();
    expect(within(jordanRow).getByText("Score: 13 / 14")).toBeInTheDocument();
    expect(within(jordanRow).getByText(/^Started /)).toBeInTheDocument();
    expect(within(jordanRow).getByText(/^Submitted /)).toBeInTheDocument();

    const sofiaRow = sofiaName.closest("li")!;
    expect(within(sofiaRow).getByText("Attempt 1")).toBeInTheDocument();
    expect(within(sofiaRow).getByText("Submitted")).toBeInTheDocument();
    expect(within(sofiaRow).getByText("Score: Not released")).toBeInTheDocument();

    expect(screen.queryByText(/Boundary inputs verify loop index bounds/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Checks first and last loop iterations/i)).not.toBeInTheDocument();
    expect(responseCalls).not.toHaveBeenCalled();
  });

  it("formats signed negative and decimal scores and handles in-progress attempts", async () => {
    const axTest = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.axMock)!;
    const divya = mockDb.testAttempts.find((row) => row.id === TEST_ATTEMPT.axDivyaMock)!;
    mockDb.testAttempts.push({
      ...divya,
      id: "tat-ax-divya-mock-2",
      attemptNumber: 2,
      status: "marked",
      scorePoints: -1.25,
      clientId: "55555555-5555-4555-8555-000000000002",
    });

    const apexView = renderAttemptList(axTest, true, persona(TENANT.apex, "teacher"));
    expect(await screen.findByText("Score: 3 / 12")).toBeInTheDocument();
    expect(screen.getByText("Score: -2 / 12")).toBeInTheDocument();
    expect(screen.getByText("Score: -1.25 / 12")).toBeInTheDocument();
    expect(screen.getByText("Released")).toBeInTheDocument();
    expect(screen.getByText("Auto-submitted")).toBeInTheDocument();
    apexView.unmount();

    const hmTest = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.hmTheoryCheck)!;
    const priya: DemoPersona = { ...persona(TENANT.harmony, "teacher"), userId: USER.hmPriya };
    renderAttemptList(hmTest, true, priya);
    expect(await screen.findByText("Rachel Lim")).toBeInTheDocument();
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText("Not submitted yet")).toBeInTheDocument();
    expect(screen.getByText("Score: Not released")).toBeInTheDocument();
  });

  it("hides unreleased scores from learners and shows scores once released", async () => {
    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.nbCsMidterm)!;
    const learner = persona(TENANT.northbridge, "learner");

    const hiddenView = renderAttemptList(test, false, learner);
    expect(await screen.findByText("Attempt 1")).toBeInTheDocument();
    expect(screen.getByText("Submitted")).toBeInTheDocument();
    expect(screen.getByText("Score: Not released")).toBeInTheDocument();
    expect(screen.queryByText(/13 \/ 14/)).not.toBeInTheDocument();
    expect(screen.queryByText("Sofia Gomez")).not.toBeInTheDocument();
    hiddenView.unmount();

    const jordanAttempt = mockDb.testAttempts.find((row) => row.id === TEST_ATTEMPT.nbJordanMid)!;
    jordanAttempt.status = "released";

    renderAttemptList(test, false, learner);
    expect(await screen.findByText("Released")).toBeInTheDocument();
    expect(screen.getByText("Score: 13 / 14")).toBeInTheDocument();
  });

  it("shows empty state and retries after a load failure", async () => {
    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.rvFracQuiz)!;
    const amira: DemoPersona = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
    mockDb.testAttempts = mockDb.testAttempts.filter((row) => row.testId !== test.id);

    const emptyView = renderAttemptList(test, true, amira);
    expect(await screen.findByText("No attempts yet")).toBeInTheDocument();
    emptyView.unmount();

    server.use(
      http.get(
        "*/api/v1/online-tests/:id/attempts",
        () => HttpResponse.json({ error: { code: "internal", message: "fail" } }, { status: 500 }),
        { once: true },
      ),
    );
    renderAttemptList(test, true, amira);
    expect(await screen.findByText("Attempts could not be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No attempts yet")).toBeInTheDocument();
  });
});
