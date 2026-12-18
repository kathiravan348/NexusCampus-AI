import { LEARNER, mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/internships";
const title = "Internships & apprenticeships";
const T = { timeout: 5000 } as const;

const M68_PATHS = [
  "/internships",
  "/logbook-entries",
  "/employer-reviews",
  "/logbook-summaries",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function asNbRole(personId: string, role: "teacher" | "learner") {
  const nb = TENANT.northbridge;
  const user = mockDb.users.find((row) => row.tenantId === nb && row.personId === personId)!;
  user.status = "active";
  const template = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...template, id: `m68-ui-${role}`, userId: user.id });
  return {
    tenantId: nb,
    userId: user.id,
    roleId: roleId(nb, role),
    labelKey: `m02.persona.${role}`,
  };
}

afterEach(() => {
  resetMockDb();
});

describe("InternshipsPage (M68)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M68")?.load();
  }, 20_000);

  it("shows all four tabs for Northbridge admin with statuses, terminated reason, unpaid, sealed details, reviews and AI summaries", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Internships", "Logbook", "Reviews", "AI summaries"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Internships tab: all four statuses, stipend & Unpaid, terminated reason, supervisor only on open.
    const list = await screen.findByRole("list", { name: "Internships" }, T);
    expect(await within(list).findByText("Starbrook Systems", {}, T)).toBeVisible();
    for (const status of ["Planned", "Active", "Completed", "Terminated"]) {
      expect(within(list).getByText(status)).toBeVisible();
    }

    const sofiaCard = within(list).getByText("Cloudfern Labs").closest("li")!;
    expect(within(sofiaCard).getByText(/650\.00/)).toBeVisible();
    expect(within(sofiaCard).queryByText(/labs@example\.com/)).not.toBeInTheDocument();
    fireEvent.click(within(sofiaCard).getByRole("button", { name: "Show details" }));
    expect(within(sofiaCard).getByText(/Casey Birch/)).toBeVisible();
    expect(within(sofiaCard).getByText(/labs@example\.com/)).toBeVisible();

    const noraCard = within(list).getByText("Silverleaf Design").closest("li")!;
    expect(within(noraCard).getByText("Unpaid")).toBeVisible();
    expect(within(noraCard).getByText(/Host project ended early/)).toBeVisible();

    // Logbook tab: no draft week for admin; tasks, learning and returned comment only when opened.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
    const logbookList = await screen.findByRole("list", { name: "Logbook" }, T);
    expect(await within(logbookList).findByText("Returned", {}, T)).toBeVisible();
    expect(within(logbookList).queryByText(/only you can see this/)).not.toBeInTheDocument();
    expect(
      within(logbookList).queryByText("Please include the validation steps used."),
    ).not.toBeInTheDocument();
    const returnedCard = within(logbookList).getByText("Returned").closest("li")!;
    fireEvent.click(within(returnedCard).getByRole("button", { name: "Show entry" }));
    expect(
      within(returnedCard).getByText("Organised sample datasets and checked column labels."),
    ).toBeVisible();
    expect(
      within(returnedCard).getByText("Please include the validation steps used."),
    ).toBeVisible();

    // Reviews tab: Mid-point & Final, scores as text ("n of 5"), Yes / Not stated.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    const reviewList = await screen.findByRole("list", { name: "Reviews" }, T);
    expect(await within(reviewList).findByText("Final", {}, T)).toBeVisible();
    expect(within(reviewList).getAllByText("Mid-point").length).toBeGreaterThan(0);
    expect(within(reviewList).getByText(/5 of 5/)).toBeVisible();
    expect(within(reviewList).getByText(/Recommend to hire: Yes/)).toBeVisible();
    expect(within(reviewList).getAllByText(/Recommend to hire: Not stated/).length).toBeGreaterThan(
      0,
    );

    // AI summaries tab: AI label on every row, decisions, Not decided, and no decide control.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
    const summaryList = await screen.findByRole("list", { name: "AI summaries" }, T);
    expect(
      (await within(summaryList).findAllByText("AI suggestion — a person decides", {}, T)).length,
    ).toBe(3);
    expect(within(summaryList).getByText("Pending")).toBeVisible();
    expect(within(summaryList).getByText("Accepted")).toBeVisible();
    expect(within(summaryList).getByText("Rejected")).toBeVisible();
    expect(within(summaryList).getByText("Not decided")).toBeVisible();

    // Privacy & read-only checks.
    expect(document.title).not.toContain("labs@example.com");
    expect(document.title).not.toContain("Organised sample datasets");
    expect(document.title).not.toContain("Please include the validation steps");
    expect(
      screen.queryByRole("button", {
        name: /add|create|edit|delete|save|submit|approve|return|accept|reject|decide/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("scopes a mentor to their mentored internships only", async () => {
    const sofiaInternship = mockDb.internships.find((row) => row.hostName === "Cloudfern Labs")!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.id === sofiaInternship.mentorStaffProfileId,
    )!;
    for (const row of mockDb.internships) {
      if (row.id !== sofiaInternship.id) row.mentorStaffProfileId = "other-mentor";
    }
    const mentor = asNbRole(staff.personId, "teacher");

    renderApp(route, { as: mentor, modules: MODULES });
    const list = await screen.findByRole("list", { name: "Internships" }, T);
    expect(await within(list).findByText("Cloudfern Labs", {}, T)).toBeVisible();
    expect(within(list).queryByText("Starbrook Systems")).not.toBeInTheDocument();
    expect(within(list).queryByText("Willowcrest Workshop")).not.toBeInTheDocument();
    expect(within(list).queryByText("Silverleaf Design")).not.toBeInTheDocument();
  });

  it("scopes a Northbridge learner to own internship, draft week with learner-only badge, and empty summaries", async () => {
    const sofiaLearner = mockDb.learners.find((row) => row.id === LEARNER.nbSofia)!;
    const learner = asNbRole(sofiaLearner.personId, "learner");

    renderApp(route, { as: learner, modules: MODULES });
    const list = await screen.findByRole("list", { name: "Internships" }, T);
    expect(await within(list).findByText("Cloudfern Labs", {}, T)).toBeVisible();
    expect(within(list).queryByText("Starbrook Systems")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
    const logbookList = await screen.findByRole("list", { name: "Logbook" }, T);
    expect(
      await within(logbookList).findByText("Draft — only you can see this", {}, T),
    ).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
    expect(await screen.findByText("No summaries to show", {}, T)).toBeVisible();
  });

  it("requests only /internships on open and other M68 paths only after their tab opens", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Cloudfern Labs", {}, T);
      expect(requested(fetch.mock.calls, "/internships")).toBe(true);
      expect(requested(fetch.mock.calls, "/logbook-entries")).toBe(false);
      expect(requested(fetch.mock.calls, "/employer-reviews")).toBe(false);
      expect(requested(fetch.mock.calls, "/logbook-summaries")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/logbook-entries")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/employer-reviews")).toBe(false);
      expect(requested(fetch.mock.calls, "/logbook-summaries")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/employer-reviews")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/logbook-summaries")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/logbook-summaries")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("denies a guardian without m68.internship.read and hides M68 on Riverside (not entitled)", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const first = renderApp(route, {
        as: persona(TENANT.northbridge, "guardian"),
        modules: MODULES,
      });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M68_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
      first.unmount();

      renderApp("/", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
