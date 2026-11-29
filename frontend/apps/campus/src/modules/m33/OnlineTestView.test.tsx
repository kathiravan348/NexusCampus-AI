import { ONLINE_TEST, TENANT, USER, mockDb, type DemoPersona } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { LOCALE_STORAGE_KEY } from "../../app/TenantRuntime";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { OnlineTestView } from "./OnlineTestView";

function renderTestView(testId: string, who: DemoPersona, spaceTitle?: string) {
  signInAs(who);
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <OnlineTestView testId={testId} {...(spaceTitle ? { spaceTitle } : {})} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe("OnlineTestView (M33)", () => {
  it("shows fixed and pool sections, proctored note, rules, attempts and stats", async () => {
    renderTestView(ONLINE_TEST.axMock, persona(TENANT.apex, "teacher"), "Foundation Algebra");

    expect(
      await screen.findByRole("heading", { level: 2, name: "STEM Timed Mock 1" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Foundation Algebra")).toBeInTheDocument();
    expect(screen.getByText("Graded")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("Proctored")).toBeInTheDocument();
    expect(
      screen.getByText("Proctored test. Sessions follow your institution's proctoring rules."),
    ).toBeInTheDocument();
    expect(screen.getByText("60 min")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.getByText("After close")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start test|resume/i })).not.toBeInTheDocument();

    const sectionsList = screen.getByRole("list", { name: "Sections" });
    const sectionItems = within(sectionsList).getAllByRole("listitem");
    expect(sectionItems).toHaveLength(2);
    expect(sectionItems[0]).toHaveTextContent("Section A — Quadratics");
    expect(sectionItems[0]).toHaveTextContent("2 items");
    expect(sectionItems[1]).toHaveTextContent("Section B — Mechanics");
    expect(sectionItems[1]).toHaveTextContent("1 from pool");

    expect(await screen.findByRole("heading", { level: 3, name: "Attempts" })).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 3, name: "Item statistics" }),
    ).toBeInTheDocument();
  });

  it("shows no time limit, unlimited attempts, no pass mark and release rules", async () => {
    const adaptive = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.axAdaptive)!;
    adaptive.timeLimitMinutes = null;
    adaptive.passMarkBps = null;

    const first = renderTestView(ONLINE_TEST.axAdaptive, persona(TENANT.apex, "teacher"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Adaptive Diagnostic" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Adaptive")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("No time limit")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("None")).toBeInTheDocument();
    expect(screen.getByText("Immediately")).toBeInTheDocument();
    expect(screen.getByText("Adaptive Pool")).toBeInTheDocument();
    expect(screen.getByText("3 from pool")).toBeInTheDocument();
    expect(screen.queryByText("Proctored")).not.toBeInTheDocument();
    first.unmount();

    const amira: DemoPersona = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
    const practice = renderTestView(ONLINE_TEST.rvFracQuiz, amira);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Fractions Practice" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Unlimited")).toBeInTheDocument();
    practice.unmount();

    renderTestView(ONLINE_TEST.nbCsMidterm, persona(TENANT.northbridge, "teacher"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "CS101 Midterm" }),
    ).toBeInTheDocument();
    expect(screen.getByText("When released by staff")).toBeInTheDocument();
    expect(screen.getByText("45 min")).toBeInTheDocument();
    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.getByText("Theory & Design")).toBeInTheDocument();
    expect(screen.getByText("2 items")).toBeInTheDocument();
  });

  it("shows the closed-test reason without start or stats, and not-found across tenants", async () => {
    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.nbCsMidterm)!;
    test.status = "closed";
    const learnerView = renderTestView(
      ONLINE_TEST.nbCsMidterm,
      persona(TENANT.northbridge, "learner"),
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "CS101 Midterm" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("This test is closed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 3, name: "Item statistics" }),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Score: Not released")).toBeInTheDocument();
    learnerView.unmount();

    const amira: DemoPersona = {
      ...persona(TENANT.riverside, "teacher"),
      userId: USER.rvAmira,
    };
    renderTestView(ONLINE_TEST.nbCsMidterm, amira);
    expect(await screen.findByRole("heading", { name: "Test not found" })).toBeInTheDocument();
  });

  it("disables start offline and resumes an existing attempt without starting another", async () => {
    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.nbCsMidterm)!;
    test.opensAt = "2020-01-01T00:00:00Z";
    test.closesAt = "2099-01-01T00:00:00Z";
    test.status = "open";
    test.attemptsAllowed = 2;
    const who = persona(TENANT.northbridge, "learner");
    const first = renderTestView(test.id, who);
    const start = await screen.findByRole("button", { name: "Start test" });
    const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(start).toBeDisabled();
      expect(await screen.findByText("Starting a test needs a connection.")).toBeVisible();
    } finally {
      network.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
    fireEvent.click(start);
    expect(await screen.findByRole("button", { name: "Submit test" })).toBeEnabled();
    const count = mockDb.testAttempts.length;
    first.unmount();
    renderTestView(test.id, who);
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    expect(await screen.findByRole("button", { name: "Submit test" })).toBeEnabled();
    expect(mockDb.testAttempts).toHaveLength(count);
  });

  it("explains a future opening and an exhausted attempt allowance", async () => {
    const test = mockDb.onlineTests.find((row) => row.id === ONLINE_TEST.nbCsMidterm)!;
    const who = persona(TENANT.northbridge, "learner");
    test.status = "open";
    test.attemptsAllowed = 1;
    test.opensAt = "2098-01-01T00:00:00Z";
    test.closesAt = "2099-01-01T00:00:00Z";
    const first = renderTestView(test.id, who);
    expect(await screen.findByText("This test is not open yet.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start test" })).not.toBeInTheDocument();
    first.unmount();
    test.opensAt = "2020-01-01T00:00:00Z";
    renderTestView(test.id, who);
    expect(await screen.findByText("No attempts left.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start test" })).not.toBeInTheDocument();
  });

  it("offers no learner action to a guardian", async () => {
    renderTestView(ONLINE_TEST.rvFracQuiz, persona(TENANT.riverside, "guardian"));
    await screen.findByRole("link", { name: "Back to online tests" });
    await screen.findAllByRole("heading");
    expect(screen.queryByRole("button", { name: /start test|resume/i })).not.toBeInTheDocument();
  });

  it("applies RTL direction when the active locale is RTL", async () => {
    const institution = mockDb.institutions.find((row) => row.tenantId === TENANT.riverside)!;
    institution.locale.supportedLocales.push("ar");
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ [TENANT.riverside]: "ar" }));

    renderTestView(ONLINE_TEST.rvFracQuiz, {
      ...persona(TENANT.riverside, "teacher"),
      userId: USER.rvAmira,
    });

    await waitFor(() => {
      const heading = screen.getByRole("heading", { level: 2, name: "Fractions Practice" });
      expect(heading.closest("[dir='rtl']")).not.toBeNull();
    });
  });
});
