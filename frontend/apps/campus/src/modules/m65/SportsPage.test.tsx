import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/sports";
const title = "Sports & athletics";
const T = { timeout: 5000 } as const;

const M65_PATHS = [
  "/sport-teams",
  "/sport-fixtures",
  "/match-contributions",
  "/training-sessions",
  "/training-attendance",
  "/fitness-records",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

afterEach(() => {
  resetMockDb();
});

describe("SportsPage (M65)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M65")?.load();
  }, 20_000);

  it("shows Teams, Fixtures, Training and Fitness for Riverside admin with house fixture, scores, contributions, corrected attendance under Earlier marks, restricted fitness and no write controls", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Teams", "Fixtures", "Training", "Fitness"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Teams: sorted in name order, squad opens with captain & position.
    const teamList = await screen.findByRole("list", { name: "Teams" }, T);
    const teamItems = await within(teamList).findAllByRole("listitem", {}, T);
    expect(teamItems[0]).toHaveTextContent("Riverside U13 Girls Track");
    expect(teamItems[1]).toHaveTextContent("Riverside U15 Boys Football");

    fireEvent.click(within(teamItems[1]!).getByRole("button", { name: "Show squad" }));
    const squadList = await within(teamItems[1]!).findByRole("list", { name: "Squad" }, T);
    expect(within(squadList).getByText("Captain")).toBeVisible();
    expect(within(squadList).getByText("Forward")).toBeVisible();
    expect(within(squadList).getByText("Midfielder")).toBeVisible();

    // Fixtures: house fixture shows house name; played fixtures show score, outcome and contributions.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Fixtures" }));
    const fixtureList = await screen.findByRole("list", { name: "Fixtures" }, T);
    const houseCard = (await within(fixtureList).findByText(/vs Cedar/i, {}, T)).closest("li")!;
    expect(within(houseCard).getByText("House")).toBeVisible();
    expect(within(houseCard).getByText("42 – 36")).toBeVisible();
    expect(within(houseCard).getByText("Win")).toBeVisible();

    const footballCard = within(fixtureList).getByText("vs Oakridge High School").closest("li")!;
    expect(within(footballCard).getByText("2 – 2")).toBeVisible();
    expect(within(footballCard).getByText("Draw")).toBeVisible();
    fireEvent.click(within(footballCard).getByRole("button", { name: "Show contributions" }));
    const contribList = await within(footballCard).findByRole("list", { name: "Contributions" }, T);
    expect(await within(contribList).findByText("Goal", {}, T)).toBeVisible();
    expect(within(contribList).getByText("Assist")).toBeVisible();
    expect(within(contribList).getAllByText("64 min").length).toBeGreaterThanOrEqual(1);

    // Training: opened session shows latest mark and superseded mark under Earlier marks.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
    const trainingList = await screen.findByRole("list", { name: "Training" }, T);
    const sessionCard = (await within(trainingList).findByText("Passing drills", {}, T)).closest(
      "li",
    )!;
    fireEvent.click(within(sessionCard).getByRole("button", { name: "Show attendance" }));
    const latestList = await within(sessionCard).findByRole("list", { name: "Attendance" }, T);
    expect(await within(latestList).findAllByText("Present", {}, T)).toHaveLength(2);
    const earlierList = await within(sessionCard).findByRole("list", { name: "Earlier marks" }, T);
    expect(within(earlierList).getByText("Absent")).toBeVisible();

    // Fitness: restricted note, measurement with unit, note, and no write controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Fitness" }));
    expect(await screen.findByText(/Restricted/i, {}, T)).toBeVisible();
    const fitnessList = await screen.findByRole("list", { name: "Fitness" }, T);
    expect(await within(fitnessList).findByText("Shuttle run", {}, T)).toBeVisible();
    expect(within(fitnessList).getByText("11.4 s")).toBeVisible();
    expect(within(fitnessList).getByText("Note: Retest next term")).toBeVisible();
    expect(document.title).not.toContain("Shuttle run");
    expect(document.title).not.toContain("11.4");
    expect(
      screen.queryByRole("button", {
        name: /add|create|edit|delete|save|record|mark|submit|remove/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows Northbridge inactive team with empty squad only when Include inactive is on", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const teamList = await screen.findByRole("list", { name: "Teams" }, T);
    expect(await within(teamList).findByText("Northbridge Mixed Basketball", {}, T)).toBeVisible();
    expect(within(teamList).getByText("All ages")).toBeVisible();
    expect(within(teamList).queryByText("Northbridge Winter Rowing")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Include inactive" }));
    const rowingHeading = await screen.findByText("Northbridge Winter Rowing", {}, T);
    const rowingCard = rowingHeading.closest("li")!;
    expect(within(rowingCard).getByText("Inactive")).toBeVisible();

    fireEvent.click(within(rowingCard).getByRole("button", { name: "Show squad" }));
    expect(await within(rowingCard).findByText("No squad members yet", {}, T)).toBeVisible();
  });

  it("scopes Riverside learner to active teams, own squad and attendance only, no Fitness tab and no /fitness-records call", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
      for (const tab of ["Teams", "Fixtures", "Training"]) {
        expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
      }
      expect(screen.queryByRole("tab", { name: "Fitness" })).not.toBeInTheDocument();
      expect(screen.queryByRole("switch", { name: "Include inactive" })).not.toBeInTheDocument();

      const teamList = await screen.findByRole("list", { name: "Teams" }, T);
      const footballCard = (
        await within(teamList).findByText("Riverside U15 Boys Football", {}, T)
      ).closest("li")!;
      fireEvent.click(within(footballCard).getByRole("button", { name: "Show squad" }));
      const squadList = await within(footballCard).findByRole("list", { name: "Squad" }, T);
      expect(within(squadList).getAllByRole("listitem")).toHaveLength(1);

      const trackCard = within(teamList).getByText("Riverside U13 Girls Track").closest("li")!;
      fireEvent.click(within(trackCard).getByRole("button", { name: "Show squad" }));
      expect(await within(trackCard).findByText("No squad members yet", {}, T)).toBeVisible();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
      const trainingList = await screen.findByRole("list", { name: "Training" }, T);
      const sessionCard = (await within(trainingList).findByText("Passing drills", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(sessionCard).getByRole("button", { name: "Show attendance" }));
      const attendanceList = await within(sessionCard).findByRole(
        "list",
        { name: "Attendance" },
        T,
      );
      expect(await within(attendanceList).findAllByRole("listitem", {}, T)).toHaveLength(1);
      expect(requested(fetch.mock.calls, "/fitness-records")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("requests only /sport-teams on open, and other M65 paths only when their tab or a row is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByText("Riverside U15 Boys Football", {}, T);
      expect(requested(fetch.mock.calls, "/sport-teams")).toBe(true);
      expect(requested(fetch.mock.calls, "/sport-fixtures")).toBe(false);
      expect(requested(fetch.mock.calls, "/match-contributions")).toBe(false);
      expect(requested(fetch.mock.calls, "/training-sessions")).toBe(false);
      expect(requested(fetch.mock.calls, "/training-attendance")).toBe(false);
      expect(requested(fetch.mock.calls, "/fitness-records")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fixtures" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/sport-fixtures")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/match-contributions")).toBe(false);

      const oakridgeCard = (await screen.findByText("vs Oakridge High School", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(oakridgeCard).getByRole("button", { name: "Show contributions" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/match-contributions")).toBe(true),
        T,
      );

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/training-sessions")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/training-attendance")).toBe(false);

      const sessionCard = (await screen.findByText("Passing drills", {}, T)).closest("li")!;
      fireEvent.click(within(sessionCard).getByRole("button", { name: "Show attendance" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/training-attendance")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/fitness-records")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fitness" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/fitness-records")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("denies a role without m65.sports.read and hides M65 on Little Steps (not entitled)", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => !p.startsWith("m65."));
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const first = renderApp(route, {
        as: persona(TENANT.riverside, "teacher"),
        modules: MODULES,
      });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M65_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
      first.unmount();

      renderApp("/", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
