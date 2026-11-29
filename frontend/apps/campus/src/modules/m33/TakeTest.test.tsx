import type { QuestionItem, QuestionKind } from "@nexus/contracts";
import { COURSE_SPACE, ONLINE_TEST, TENANT, mockDb } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const kinds: QuestionKind[] = [
  "single_choice",
  "true_false",
  "multiple_choice",
  "short_text",
  "numeric",
  "essay",
  "order",
];

async function start(kindsToUse = kinds) {
  const who = persona(TENANT.riverside, "learner");
  const user = mockDb.users.find((row) => row.id === who.userId)!;
  const learner = mockDb.learners.find((row) => row.personId === user.personId)!;
  const space = mockDb.courseSpaces.find((row) => row.id === COURSE_SPACE.rvY5Math)!;
  const enrolment = mockDb.enrolments.find(
    (row) =>
      row.tenantId === who.tenantId &&
      row.status === "active" &&
      row.classGroupId !== null &&
      space.classGroupIds.includes(row.classGroupId) &&
      (space.academicYearId === null || row.academicYearId === space.academicYearId),
  )!;
  mockDb.enrolments.push({ ...enrolment, id: "enr-taking-test", learnerId: learner.id });
  const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.rvFracQuiz)!;
  const base = mockDb.questionItems.find((row) => row.tenantId === who.tenantId)!;
  const items: QuestionItem[] = kindsToUse.map((kind) => {
    const choice = ["single_choice", "multiple_choice", "true_false", "order"].includes(kind);
    return {
      ...base,
      id: "item-taking-" + kind,
      stem: "Question for " + kind,
      kind,
      status: "approved",
      options: choice
        ? [
            { id: "a", text: "First", correct: kind !== "order" },
            { id: "b", text: "Second", correct: false },
          ]
        : [],
      acceptedAnswers: kind === "short_text" ? ["example"] : [],
      numericAnswer: kind === "numeric" ? { value: 0, tolerance: 0 } : null,
      maxPoints: 2,
      negativePoints: kind === "single_choice" ? 0.5 : 0,
    };
  });
  mockDb.questionItems.push(...items);
  test.sections = [
    {
      id: "taking-section",
      title: "Practice questions",
      pool: null,
      itemIds: items.map((item) => item.id),
    },
  ];
  test.opensAt = "2020-01-01T00:00:00Z";
  test.closesAt = "2099-01-01T00:00:00Z";
  test.timeLimitMinutes = 10;
  test.showResults = "immediately";
  renderApp("/teaching/tests?test=" + test.id, { as: who, modules: MODULES });
  fireEvent.click(await screen.findByRole("button", { name: "Start test" }));
  await screen.findByText(items[0]!.stem);
  return mockDb.testAttempts.find(
    (row) => row.testId === test.id && row.learnerId === learner.id && row.status === "in_progress",
  )!;
}

async function confirm() {
  fireEvent.click(await screen.findByRole("button", { name: "Submit test" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm submission" }));
}

afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
});

describe("Taking a Riverside test", () => {
  it("answers all seven kinds, flags one, reviews counts and submits with unreleased results", async () => {
    const attempt = await start();
    expect(await screen.findByText("Wrong answer penalty: 0.5")).toBeVisible();
    fireEvent.click(screen.getByRole("radio", { name: "First" }));
    fireEvent.click(screen.getByRole("button", { name: "Flag for review" }));
    const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));
    next();
    fireEvent.click(await screen.findByRole("radio", { name: "Second" }));
    next();
    fireEvent.click(await screen.findByRole("checkbox", { name: "First" }));
    next();
    fireEvent.change(await screen.findByRole("textbox", { name: "Question for short_text" }), {
      target: { value: "example" },
    });
    next();
    fireEvent.change(await screen.findByRole("textbox", { name: "Question for numeric" }), {
      target: { value: "0" },
    });
    next();
    fireEvent.change(await screen.findByRole("textbox", { name: "Question for essay" }), {
      target: { value: "An essay answer" },
    });
    next();
    fireEvent.click(await screen.findByRole("button", { name: "Use this order" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit test" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Unanswered questions: 0");
    expect(dialog).toHaveTextContent("Flagged questions: 1");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm submission" }));
    expect(
      await screen.findByRole("heading", { name: "Submitted" }, { timeout: 5000 }),
    ).toBeVisible();
    expect(screen.getByText("Results not released yet")).toBeVisible();
    expect(
      mockDb.testResponses.filter((response) => response.attemptId === attempt.id),
    ).toHaveLength(7);
  });

  it("keeps a failed essay save private and flushes the retry before submission", async () => {
    const secret = "private personal response";
    const spies = (
      [
        "assert",
        "clear",
        "count",
        "countReset",
        "debug",
        "dir",
        "dirxml",
        "error",
        "group",
        "groupCollapsed",
        "groupEnd",
        "info",
        "log",
        "table",
        "time",
        "timeEnd",
        "timeLog",
        "trace",
        "warn",
      ] as const
    )
      .filter((method) => typeof console[method] === "function")
      .map((method) => vi.spyOn(console, method));
    await start(["essay"]);
    server.use(
      http.put(
        "*/api/v1/attempts/:id/responses/:item",
        () =>
          HttpResponse.json(
            { error: { code: "invalid_request", message: secret } },
            { status: 422 },
          ),
        { once: true },
      ),
    );
    const field = await screen.findByRole("textbox", { name: "Question for essay" });
    fireEvent.change(field, { target: { value: secret } });
    expect(await screen.findByText("Not saved, retry", {}, { timeout: 3000 })).toBeVisible();
    expect(
      screen.queryAllByRole("alert").every((alert) => !alert.textContent?.includes(secret)),
    ).toBe(true);
    expect(window.location.href).not.toContain(secret);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await confirm();
    expect(await screen.findByRole("heading", { name: "Submitted" })).toBeVisible();
    for (const spy of spies)
      expect(
        JSON.stringify(spy.mock.calls, (_, value: unknown) =>
          value instanceof Error ? value.message : value,
        ),
      ).not.toContain(secret);
  });

  it("announces time thresholds, locks answers and automatically submits exactly once", async () => {
    const attempt = await start(["single_choice"]);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent = vi.fn();
    server.use(
      http.post("*/api/v1/attempts/:id/submit", async () => {
        sent();
        await held;
        return HttpResponse.json({
          ...attempt,
          status: "auto_submitted",
          submittedAt: new Date().toISOString(),
          scorePoints: 0,
        });
      }),
    );
    const clock = vi.spyOn(Date, "now");
    const advance = (minutes: number) => {
      clock.mockReturnValue(Date.parse(attempt.startedAt) + minutes * 60000);
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
    };
    try {
      advance(5);
      expect(await screen.findByText("5 minutes left")).toHaveAttribute("aria-live", "polite");
      advance(9);
      expect(await screen.findByText("One minute left")).toBeInTheDocument();
      advance(10);
      expect(await screen.findByText("Time is up. Answers are locked.")).toBeVisible();
      expect(screen.getByRole("radio", { name: "First" })).toBeDisabled();
      advance(11);
      await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    } finally {
      release();
      clock.mockRestore();
    }
    expect(await screen.findByRole("heading", { name: "Submitted" })).toBeVisible();
    expect(screen.getByText("Score: 0 / 2")).toBeVisible();
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("locks the editor on a server deadline conflict even while the local clock has time left", async () => {
    await start(["single_choice"]);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const conflict = () =>
      HttpResponse.json(
        { error: { code: "conflict", message: "Deadline passed" } },
        { status: 409 },
      );
    server.use(
      http.put("*/api/v1/attempts/:id/responses/:item", conflict),
      http.post("*/api/v1/attempts/:id/submit", async () => {
        await held;
        return conflict();
      }),
    );
    try {
      fireEvent.click(await screen.findByRole("radio", { name: "First" }));
      expect(await screen.findByText("Time is up. Answers are locked.")).toBeVisible();
      expect(screen.getByRole("radio", { name: "First" })).toBeDisabled();
    } finally {
      release();
    }
    expect(
      await screen.findByText("Could not submit. Check your answers and try again."),
    ).toBeVisible();
  });

  it("queues an answer and submission offline and replays them in order on reconnect", async () => {
    const attempt = await start(["single_choice"]);
    const writes: string[] = [];
    const observe = ({ request }: { request: Request }) => {
      if (request.method !== "GET" && request.url.includes("/attempts/" + attempt.id + "/"))
        writes.push(request.method);
    };
    server.events.on("request:start", observe);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      fireEvent.click(await screen.findByRole("radio", { name: "First" }));
      expect(await screen.findByText("Saved on this device — will sync")).toBeVisible();
      await confirm();
      expect(
        await screen.findByRole("heading", { name: "Submission saved on this device — will sync" }),
      ).toBeVisible();
      expect(writes).toEqual([]);
      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(writes).toEqual(["PUT", "POST"]), { timeout: 5000 });
    } finally {
      server.events.removeListener("request:start", observe);
      online.mockRestore();
    }
  });
});
