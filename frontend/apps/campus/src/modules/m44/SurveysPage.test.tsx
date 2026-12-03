import { getCached } from "@nexus/offline";
import { mockDb, SURVEY, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/surveys";
const open = async (title: string, action: "Open" | "Answer" = "Open") => {
  const list = await screen.findByRole("list", { name: "Surveys" });
  const row = within(list).getByText(title).closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: action }));
};

describe("SurveysPage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a Northbridge admin results, a published AI summary and the instructor survey", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Surveys" })).toBeInTheDocument();
    expect(screen.getByText("Demo data. Nothing on this screen is real.")).toBeInTheDocument();
    await open("CS101 Lab Experience Check-in");
    expect(await screen.findByText("Average 4.4 of 5")).toBeInTheDocument();
    expect(screen.getByText("Live walkthrough: 3 answers")).toBeInTheDocument();
    expect(screen.getByText("No results yet.")).toBeInTheDocument();
    expect(
      screen.getByText("Free-text answers are summarised below; they are never listed."),
    ).toBeInTheDocument();
    expect(await screen.findByText("AI summary")).toBeInTheDocument();
    expect(screen.getByText(/^Published on /)).toBeInTheDocument();
    expect(
      screen.getByText("Worked examples and guided checklists (3 mentions)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Anonymous — no names are stored")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to surveys" }));
    await open("CS101 Instructor Feedback");
    expect(await screen.findByText("Average 4.6 of 5")).toBeInTheDocument();
    expect(await screen.findByText("Draft — not published")).toBeInTheDocument();
    expect(screen.getByText(/^About: /)).toBeInTheDocument();
  });

  it("hides a Riverside question with too few responses", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Autumn Term Staff Workload Pulse");
    expect(await screen.findByText("Hidden — fewer than 5 responses")).toBeInTheDocument();
    expect(
      screen.getByText("Confidential — only the survey owner sees answers"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Average /)).not.toBeInTheDocument();
  });

  it("lets a Riverside admin answer the open staff pulse and then see Answered, as the teacher does at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const adminView = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });
    await open("Autumn Term Staff Workload Pulse", "Answer");
    const rating = await screen.findByRole("group", {
      name: /How manageable is your weekly planning workload\?/,
    });
    fireEvent.click(within(rating).getByRole("radio", { name: "4" }));
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    expect(await screen.findByText("Thank you, your answers were sent.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send answers" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to surveys" }));
    const list = await screen.findByRole("list", { name: "Surveys" });
    const row = within(list).getByText("Autumn Term Staff Workload Pulse").closest("li")!;
    expect(await within(row).findByText("Answered")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Open" })).toBeInTheDocument();
    adminView.unmount();

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    const teacherList = await screen.findByRole("list", { name: "Surveys" });
    const teacherRow = within(teacherList)
      .getByText("Autumn Term Staff Workload Pulse")
      .closest("li")!;
    expect(within(teacherRow).getByText("Answered")).toBeInTheDocument();
    expect(within(teacherRow).getByRole("button", { name: "Open" })).toBeInTheDocument();
  });

  it("lets a Northbridge learner answer an open survey across all four question types without seeing results or themes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const index = mockDb.surveys.findIndex((row) => row.id === SURVEY.nbCourseFeedback);
    mockDb.surveys[index] = { ...mockDb.surveys[index]!, status: "open" };
    const before = mockDb.surveyResponses.length;

    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Surveys" })).toBeInTheDocument();
    expect(screen.getByText("Demo data. Nothing on this screen is real.")).toBeInTheDocument();
    await open("CS101 Lab Experience Check-in", "Answer");

    expect(screen.queryByRole("heading", { name: "Results" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "AI theme summaries" })).not.toBeInTheDocument();

    fireEvent.click(
      within(
        screen.getByRole("group", { name: /How clearly were the CS101 lab exercises explained\?/ }),
      ).getByRole("radio", { name: "5" }),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: /Which format helped you learn most\?/ })).getByRole(
        "radio",
        { name: "Pair lab" },
      ),
    );
    const topics = screen.getByRole("group", { name: /Which topics need practice\?/ });
    fireEvent.click(within(topics).getByRole("checkbox", { name: "Loops" }));
    fireEvent.click(within(topics).getByRole("checkbox", { name: "Debugging" }));
    fireEvent.change(
      within(
        screen.getByRole("group", { name: /What would improve the lab sessions next term\?/ }),
      ).getByRole("textbox"),
      { target: { value: "More debugging drills." } },
    );

    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    expect(await screen.findByText("Thank you, your answers were sent.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Results" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "AI theme summaries" })).not.toBeInTheDocument();

    expect(mockDb.surveyResponses).toHaveLength(before + 1);
    expect(mockDb.surveyResponses[before]!.answers).toEqual([
      expect.objectContaining({ rating: 5 }),
      expect.objectContaining({ optionIndexes: [2] }),
      expect.objectContaining({ optionIndexes: [0, 2] }),
      expect.objectContaining({ text: "More debugging drills." }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Back to surveys" }));
    const list = await screen.findByRole("list", { name: "Surveys" });
    const row = within(list).getByText("CS101 Lab Experience Check-in").closest("li")!;
    expect(await within(row).findByText("Answered")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Open" })).toBeInTheDocument();
  });

  it("lets a guardian open Surveys with DemoBanner and shows no results or themes", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Surveys" })).toBeInTheDocument();
    expect(screen.getByText("Demo data. Nothing on this screen is real.")).toBeInTheDocument();
    expect(await screen.findByText("No surveys you can see.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Results" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "AI theme summaries" })).not.toBeInTheDocument();
  });

  it("keeps cached surveys readable offline (L2)", async () => {
    const who = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Autumn Term Staff Workload Pulse")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("surveys"),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    original.unmount();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      expect(await screen.findByText("Autumn Term Staff Workload Pulse")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
