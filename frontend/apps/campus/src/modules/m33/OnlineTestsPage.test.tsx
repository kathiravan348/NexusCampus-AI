import {
  COURSE_SPACE,
  ONLINE_TEST,
  TENANT,
  USER,
  mockDb,
  roleId,
  type DemoPersona,
} from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { LOCALE_STORAGE_KEY } from "../../app/TenantRuntime";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/tests";

function amira(): DemoPersona {
  return { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
}

function enrolRiversideLearner() {
  const who = persona(TENANT.riverside, "learner");
  const user = mockDb.users.find((u) => u.id === who.userId)!;
  const learner = mockDb.learners.find((l) => l.personId === user.personId)!;
  const space = mockDb.courseSpaces.find((s) => s.id === COURSE_SPACE.rvY5Math)!;
  const roster = mockDb.enrolments.filter(
    (e) =>
      e.tenantId === TENANT.riverside &&
      e.status === "active" &&
      e.classGroupId !== null &&
      space.classGroupIds.includes(e.classGroupId) &&
      (space.academicYearId === null || e.academicYearId === space.academicYearId),
  );
  if (!roster.some((e) => e.learnerId === learner.id)) {
    const enrolment = roster[0];
    if (!enrolment) throw new Error("Missing active enrolment in Year 5 South Mathematics");
    mockDb.enrolments.push({ ...enrolment, id: "enr-rv-oliver-y5-math", learnerId: learner.id });
  }
  return { who, learner };
}

describe("OnlineTestsPage (M33)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("shows teacher tests incl. drafts only with manage, filters and navigates", async () => {
    const base = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.rvFracQuiz)!;
    mockDb.onlineTests.push({
      ...base,
      id: "tst-rv-frac-draft",
      title: "Fractions Draft Quiz",
      mode: "graded",
      attemptsAllowed: 1,
      status: "draft",
      proctored: true,
    });

    const first = renderApp(route, { as: amira(), modules: MODULES });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Online tests" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toBeInTheDocument();
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    const fracLink = await screen.findByRole("link", { name: "Fractions Practice" });
    const draftLink = screen.getByRole("link", { name: "Fractions Draft Quiz" });
    expect(
      screen.getByRole("heading", { level: 2, name: "Year 5 South — Mathematics" }),
    ).toBeInTheDocument();

    const fracCard = fracLink.closest("li")!;
    expect(within(fracCard).getByText("Practice")).toBeInTheDocument();
    expect(within(fracCard).getByText("Open")).toBeInTheDocument();
    expect(within(fracCard).getByText(/^Opens /)).toBeInTheDocument();
    expect(within(fracCard).getByText(/^Closes /)).toBeInTheDocument();

    const draftCard = draftLink.closest("li")!;
    expect(within(draftCard).getByText("Graded")).toBeInTheDocument();
    expect(within(draftCard).getByText("Draft")).toBeInTheDocument();
    expect(within(draftCard).getByText("Proctored")).toBeInTheDocument();

    const filter = screen.getByLabelText("Filter by status");
    fireEvent.change(filter, { target: { value: "draft" } });
    expect(screen.getByRole("link", { name: "Fractions Draft Quiz" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Fractions Practice" })).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "archived" } });
    expect(screen.getByText("No online tests match this status")).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "all" } });
    fireEvent.click(screen.getByRole("link", { name: "Fractions Practice" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Fractions Practice" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Core Fractions")).toBeInTheDocument();
    expect(await screen.findByText("Mia Bennett")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 3, name: "Item statistics" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Back to online tests" }));
    expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
    first.unmount();

    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => p !== "m33.test.manage");

    renderApp(route, { as: amira(), modules: MODULES });
    expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Fractions Draft Quiz" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Fractions Practice" }));
    expect(await screen.findByText("Mia Bennett")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 3, name: "Item statistics" }),
    ).not.toBeInTheDocument();
  });

  it("shows learner non-draft tests, own attempts only, and hides unreleased scores", async () => {
    const { who, learner } = enrolRiversideLearner();
    const base = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.rvFracQuiz)!;
    base.opensAt = "2020-01-01T00:00:00Z";
    base.closesAt = "2099-01-01T00:00:00Z";
    mockDb.onlineTests.push(
      { ...base, id: "tst-rv-draft-hidden", title: "Fractions Hidden Draft", status: "draft" },
      {
        ...base,
        id: "tst-rv-manual-check",
        title: "Fractions Manual Check",
        status: "closed",
        showResults: "manual",
      },
    );
    const seedAttempt = mockDb.testAttempts.find((row) => row.testId === ONLINE_TEST.rvFracQuiz)!;
    mockDb.testAttempts.push({
      ...seedAttempt,
      id: "tat-rv-oliver-manual",
      testId: "tst-rv-manual-check",
      learnerId: learner.id,
      status: "marked",
      scorePoints: 5,
      maxPoints: 6,
      clientId: "55555555-5555-4555-8555-000000000001",
    });

    renderApp(route, { as: who, modules: MODULES });

    expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fractions Manual Check" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Fractions Hidden Draft" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Fractions Practice" }));
    expect(await screen.findByRole("button", { name: "Start test" })).toBeEnabled();
    expect(await screen.findByText("No attempts yet")).toBeInTheDocument();
    expect(screen.queryByText("Mia Bennett")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 3, name: "Item statistics" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Back to online tests" }));
    fireEvent.click(await screen.findByRole("link", { name: "Fractions Manual Check" }));

    expect(await screen.findByText("Attempt 1")).toBeInTheDocument();
    expect(screen.getByText("Score: Not released")).toBeInTheDocument();
    expect(screen.queryByText(/5 \/ 6/)).not.toBeInTheDocument();
  });

  it("hides the Online tests route and nav entry from a Riverside guardian", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });

    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Online tests" })).not.toBeInTheDocument();
  });

  it("shows a not-found state for another tenant's test id", async () => {
    renderApp(`${route}?test=${ONLINE_TEST.nbCsMidterm}`, { as: amira(), modules: MODULES });

    expect(await screen.findByRole("heading", { name: "Test not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to online tests" })).toBeInTheDocument();
  });

  it("renders cached online tests with Last synced while offline", async () => {
    const db = freshDb();
    const who = amira();
    const onlineView = renderApp(route, { as: who, modules: MODULES, db });

    expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    await waitFor(
      async () => {
        const entry = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          entry?.data.clientState.queries.some(
            (q) => Array.isArray(q.queryKey) && q.queryKey.includes("online-tests"),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    onlineView.unmount();

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    server.use(http.get("*/api/v1/online-tests", () => HttpResponse.error()));
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
    }
  });

  it("handles empty, error-with-retry and pseudo-locale states", async () => {
    server.use(
      http.get(
        "*/api/v1/online-tests",
        () => HttpResponse.json({ error: { code: "internal", message: "fail" } }, { status: 500 }),
        { once: true },
      ),
    );
    const errorView = renderApp(route, { as: amira(), modules: MODULES });
    expect(await screen.findByText("Online tests could not be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Fractions Practice" })).toBeInTheDocument();
    errorView.unmount();

    mockDb.onlineTests = mockDb.onlineTests.filter((row) => row.tenantId !== TENANT.riverside);
    const emptyView = renderApp(route, { as: amira(), modules: MODULES });
    expect(await screen.findByText("No online tests yet")).toBeInTheDocument();
    emptyView.unmount();

    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ [TENANT.riverside]: "en-XA" }));
    renderApp(route, { as: amira(), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: /^⟦.*⟧$/ })).toBeInTheDocument();
  });
});
