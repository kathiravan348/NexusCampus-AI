import { mockDb, SURVEY, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { listOutbox } from "@nexus/offline";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SurveyAnswerForm } from "./SurveyAnswerForm";

function openLearnerSurvey() {
  const index = mockDb.surveys.findIndex((row) => row.id === SURVEY.nbCourseFeedback);
  const opened = { ...mockDb.surveys[index]!, status: "open" as const };
  mockDb.surveys[index] = opened;
  return opened;
}

function staffPulseSurvey() {
  return mockDb.surveys.find((row) => row.id === SURVEY.rvStaffWellbeing)!;
}

function mount(ui: ReactNode, db = freshDb()) {
  return render(
    <AppProviders
      db={db}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </AppProviders>,
  );
}

describe("SurveyAnswerForm", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows anonymity first, sends all question types, omits optional blanks and never logs answers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const survey = openLearnerSurvey();
    signInAs(persona(TENANT.northbridge, "learner"));
    const before = mockDb.surveyResponses.length;
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const secret = "Keep worked trace examples in every lab.";

    mount(<SurveyAnswerForm survey={survey} />);

    const anonymity = await screen.findByText("Anonymous — no names are stored");
    const ratingGroup = screen.getByRole("group", {
      name: /How clearly were the CS101 lab exercises explained\?/,
    });
    expect(
      anonymity.compareDocumentPosition(ratingGroup) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(within(ratingGroup).getByRole("radio", { name: "4" }));

    const singleGroup = screen.getByRole("group", {
      name: /Which format helped you learn most\?/,
    });
    fireEvent.click(within(singleGroup).getByRole("radio", { name: "Written guide" }));

    // Leave the optional multiple-choice question unanswered to verify it is left out.
    const multiGroup = screen.getByRole("group", { name: /Which topics need practice\?/ });
    expect(within(multiGroup).getByText("Optional")).toBeInTheDocument();

    const textGroup = screen.getByRole("group", {
      name: /What would improve the lab sessions next term\?/,
    });
    expect(within(textGroup).getByText("0 of 500 characters")).toBeInTheDocument();
    fireEvent.change(within(textGroup).getByRole("textbox"), { target: { value: secret } });
    expect(within(textGroup).getByText(`${secret.length} of 500 characters`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));

    expect(await screen.findByText("Thank you, your answers were sent.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send answers" })).not.toBeInTheDocument();
    expect(mockDb.surveyResponses).toHaveLength(before + 1);
    const saved = mockDb.surveyResponses[before]!;
    expect(saved.anonymous).toBe(true);
    expect(saved.respondentProfileId).toBeNull();
    expect(saved.deviceId).toBeNull();
    expect(saved.answers).toEqual([
      { questionId: survey.questions[0]!.id, rating: 4, optionIndexes: [], text: null },
      { questionId: survey.questions[1]!.id, rating: null, optionIndexes: [1], text: null },
      { questionId: survey.questions[3]!.id, rating: null, optionIndexes: [], text: secret },
    ]);
    expect(window.location.href).not.toContain("worked");
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
    }
  });

  it("blocks sending with a fixed text when a required answer is missing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const survey = openLearnerSurvey();
    signInAs(persona(TENANT.northbridge, "learner"));
    const before = mockDb.surveyResponses.length;

    mount(<SurveyAnswerForm survey={survey} />);
    const textGroup = await screen.findByRole("group", {
      name: /What would improve the lab sessions next term\?/,
    });
    fireEvent.change(within(textGroup).getByRole("textbox"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Answer every required question before sending.",
    );
    expect(mockDb.surveyResponses).toHaveLength(before);
  });

  it("queues an offline response and sends it once on reconnect", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const survey = staffPulseSurvey();
    const who = persona(TENANT.riverside, "admin");
    const db = freshDb();
    signInAs(who);
    const before = mockDb.surveyResponses.length;
    mount(<SurveyAnswerForm survey={survey} />, db);
    const ratingGroup = await screen.findByRole("group", {
      name: /How manageable is your weekly planning workload\?/,
    });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      fireEvent.click(within(ratingGroup).getByRole("radio", { name: "4" }));
      fireEvent.click(screen.getByRole("button", { name: "Send answers" }));

      expect(
        await screen.findByText("Saved on this device. It will be sent when you are back online."),
      ).toBeInTheDocument();
      expect(mockDb.surveyResponses).toHaveLength(before);
      expect(await listOutbox(db, { tenantId: who.tenantId, userId: who.userId })).toHaveLength(1);

      const fetchSpy = vi.spyOn(globalThis, "fetch");
      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });

      await waitFor(async () => {
        expect(mockDb.surveyResponses).toHaveLength(before + 1);
        expect(await listOutbox(db, { tenantId: who.tenantId, userId: who.userId })).toHaveLength(
          0,
        );
      });

      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      const posts = fetchSpy.mock.calls.filter(([input, init]) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        return method.toUpperCase() === "POST" && url.includes(`/surveys/${survey.id}/responses`);
      });
      expect(posts).toHaveLength(1);
      expect(mockDb.surveyResponses).toHaveLength(before + 1);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows fixed texts on 409, 403 and 422 without echoing answer text", async () => {
    const staffPulse = staffPulseSurvey();
    const secret = "Private feedback that must never echo";

    // 409: outside the survey window.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
    signInAs(persona(TENANT.riverside, "admin"));
    const first = mount(<SurveyAnswerForm survey={staffPulse} />);
    fireEvent.click(await screen.findByRole("radio", { name: "5" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: secret } });
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    const conflict = await screen.findByRole("alert");
    expect(conflict).toHaveTextContent("This survey is closed or you have already answered it.");
    expect(conflict.textContent).not.toContain(secret);
    first.unmount();

    // 403: Northbridge admin (staff profile only) cannot answer a learner survey.
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    const learnerSurvey = openLearnerSurvey();
    signInAs(persona(TENANT.northbridge, "admin"));
    const second = mount(<SurveyAnswerForm survey={learnerSurvey} />);
    fireEvent.click(await screen.findByRole("radio", { name: "4" }));
    fireEvent.click(screen.getByRole("radio", { name: "Live walkthrough" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: secret } });
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    const forbidden = await screen.findByRole("alert");
    expect(forbidden).toHaveTextContent("You cannot answer this survey.");
    expect(forbidden.textContent).not.toContain(secret);
    second.unmount();

    // 422: server validation rejection shows a fixed text.
    server.use(
      http.post("*/api/v1/surveys/:id/responses", () =>
        HttpResponse.json(
          { error: { code: "invalid_request", message: "Invalid survey field" } },
          { status: 422 },
        ),
      ),
    );
    signInAs(persona(TENANT.riverside, "admin"));
    mount(<SurveyAnswerForm survey={staffPulse} />);
    fireEvent.click(await screen.findByRole("radio", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check your answers and try again.");
  });
});
