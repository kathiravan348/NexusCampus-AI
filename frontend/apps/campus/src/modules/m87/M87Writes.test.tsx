import type { AidApplication, AidEligibilityMatch } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/services/aid";
const T = { timeout: 5000 } as const;
const note = "Please attach proof of eligibility next term.";

function setup() {
  const guardian = persona(tenant, "guardian");
  const manager = persona(tenant, "teacher");
  const guardianUser = mockDb.users.find((row) => row.id === guardian.userId)!;
  const managerUser = mockDb.users.find((row) => row.id === manager.userId)!;
  const link = mockDb.guardianRelationships.find(
    (row) => row.tenantId === tenant && row.guardianPersonId === guardianUser.personId,
  )!;
  const learner = mockDb.learners.find((row) => row.personId === link.learnerPersonId)!;
  const person = mockDb.people.find((row) => row.id === learner.personId)!;
  const year = mockDb.calendars.find((row) => row.institutionId === learner.institutionId)!;
  const programme = mockDb.aidProgrammes.find((row) => row.tenantId === tenant)!;
  const staff = mockDb.roleProfiles.find(
    (row) =>
      row.tenantId === tenant && row.kind === "staff" && row.personId === managerUser.personId,
  )!;
  Object.assign(programme, { active: true, opensOn: "2020-01-01", closesOn: "2099-12-31" });
  for (const [index, role] of mockDb.roles.entries()) {
    if (role.tenantId !== tenant || role.permissions.includes("m87.application.submit")) continue;
    mockDb.roles[index] = {
      ...role,
      permissions: [...role.permissions, "m87.aid.read", "m87.aid.manage"],
    };
  }
  for (let index = mockDb.aidApplications.length - 1; index >= 0; index--) {
    if (mockDb.aidApplications[index]?.tenantId === tenant) mockDb.aidApplications.splice(index, 1);
  }
  return { guardian, manager, learner, person, year, programme, staff };
}

function seedApplication(
  fixture: ReturnType<typeof setup>,
  status: "draft" | "submitted" | "under_review",
): AidApplication {
  const at = "2025-02-03T03:30:00Z";
  const row: AidApplication = {
    id: `aid-application-test-${status}`,
    tenantId: tenant,
    learnerId: fixture.learner.id,
    programmeId: fixture.programme.id,
    academicYearId: fixture.year.id,
    status,
    statement: null,
    documentFileIds: [],
    submittedAt: status === "draft" ? null : at,
    decidedByStaffProfileId: null,
    decidedAt: null,
    decisionNote: null,
    createdAt: at,
    updatedAt: at,
  };
  mockDb.aidApplications.push(row);
  return row;
}

function seedMatch(application: AidApplication): AidEligibilityMatch {
  const match: AidEligibilityMatch = {
    id: "aid-match-test",
    tenantId: tenant,
    applicationId: application.id,
    aiGenerated: true,
    suggestedProgrammeIds: [application.programmeId],
    reasons: ["Meets the programme requirements."],
    createdAt: application.createdAt,
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
  };
  mockDb.aidEligibilityMatches.push(match);
  return match;
}

function observePosts() {
  const fetch = vi.spyOn(globalThis, "fetch");
  return {
    restore: () => fetch.mockRestore(),
    calls: (path: string) =>
      fetch.mock.calls.filter(([request, init]) => {
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        const url = request instanceof Request ? request.url : String(request);
        return method === "POST" && new URL(url, "http://localhost").pathname.includes(path);
      }),
  };
}

function goOffline() {
  const getter = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  return () => {
    getter.mockRestore();
    act(() => window.dispatchEvent(new Event("online")));
  };
}

async function openApplication(status: string) {
  const list = await screen.findByRole("list", { name: "All applications" });
  const badge = within(list).getByText(status);
  const row = badge.closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "View details" }));
  return within(row);
}

describe("M87 aid writes", () => {
  it("saves one draft for an own learner, submits it, and confirms withdrawal", async () => {
    const fixture = setup();
    const posts = observePosts();
    try {
      const { router } = renderApp(route, { as: fixture.guardian, modules: MODULES });
      const trigger = await screen.findByRole("button", { name: "Apply" });
      await waitFor(() => expect(trigger).toBeEnabled(), T);
      fireEvent.click(trigger);
      const dialog = within(await screen.findByRole("dialog", { name: "Apply" }));
      fireEvent.change(dialog.getByRole("combobox", { name: "Programme" }), {
        target: { value: fixture.programme.id },
      });
      fireEvent.change(dialog.getByRole("combobox", { name: "Learner" }), {
        target: { value: fixture.learner.id },
      });
      expect(
        await dialog.findByRole("option", { name: fixture.year.academicYear }),
      ).toBeInTheDocument();
      fireEvent.change(dialog.getByRole("combobox", { name: "Academic year" }), {
        target: { value: fixture.year.id },
      });
      fireEvent.change(dialog.getByRole("textbox", { name: "Statement (optional)" }), {
        target: { value: note },
      });
      const save = dialog.getByRole("button", { name: "Save draft" });
      fireEvent.click(save);
      fireEvent.click(save);
      expect(await screen.findByText("Application draft saved.")).toBeInTheDocument();
      expect(posts.calls("/aid-applications")).toHaveLength(1);
      await waitFor(() => expect(trigger).toHaveFocus(), T);
      const row = mockDb.aidApplications.find((item) => item.learnerId === fixture.learner.id);
      expect(row).toMatchObject({ status: "draft", statement: note });
      expect(await screen.findByText("Draft")).toBeInTheDocument();
      fireEvent.click(await screen.findByRole("button", { name: "Submit" }));
      expect(await screen.findByText("Submitted")).toBeInTheDocument();
      expect(await screen.findByText("Application submitted.")).toBeInTheDocument();

      const withdraw = await screen.findByRole("button", { name: "Withdraw" });
      fireEvent.click(withdraw);
      const confirm = within(await screen.findByRole("dialog", { name: "Withdraw" }));
      expect(posts.calls("/withdraw")).toHaveLength(0);
      fireEvent.click(confirm.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(withdraw).toHaveFocus(), T);
      fireEvent.click(withdraw);
      fireEvent.click(
        within(await screen.findByRole("dialog", { name: "Withdraw" })).getByRole("button", {
          name: "Confirm",
        }),
      );
      expect(await screen.findByText("Withdrawn")).toBeInTheDocument();
      expect(await screen.findByText("Application withdrawn.")).toBeInTheDocument();
      expect(posts.calls("/withdraw")).toHaveLength(1);
      expect(router.state.location.search).toBe("");
      expect(document.title).not.toContain(fixture.person.legalName);
      for (const status of screen.getAllByRole("status")) {
        expect(status).not.toHaveTextContent(note);
        expect(status).not.toHaveTextContent(fixture.person.legalName);
      }
    } finally {
      posts.restore();
    }
  });

  it("starts review and requires a rejection note before posting a decision", async () => {
    const fixture = setup();
    const application = seedApplication(fixture, "submitted");
    const means = mockDb.aidMeansTests.find((row) => row.tenantId === tenant)!;
    mockDb.aidMeansTests.push({
      ...means,
      id: "aid-means-test",
      applicationId: application.id,
      incomeBand: "lower_middle",
      annualHouseholdIncome: 987654321,
    });
    const posts = observePosts();
    try {
      renderApp(route, { as: fixture.manager, modules: MODULES });
      const row = await openApplication("Submitted");
      const tests = await row.findByRole("list", { name: "Means tests" });
      expect(within(tests).getByText("Lower-middle income")).toBeInTheDocument();
      expect(tests).toHaveTextContent(/Household size: \d+/);
      expect(tests).not.toHaveTextContent(/987654321|9,876,543/);
      fireEvent.click(await row.findByRole("button", { name: "Start review" }));
      expect(await row.findByText("Under review")).toBeInTheDocument();
      const reject = await row.findByRole("button", { name: "Reject" });
      fireEvent.click(reject);
      const dialog = within(await screen.findByRole("dialog", { name: "Reject" }));
      const confirm = dialog.getByRole("button", { name: "Confirm" });
      fireEvent.click(confirm);
      expect(await dialog.findByText("Enter a note of 1 to 500 characters.")).toBeInTheDocument();
      expect(posts.calls("/decision")).toHaveLength(0);
      fireEvent.change(dialog.getByRole("textbox", { name: "Rejection note" }), {
        target: { value: note },
      });
      fireEvent.click(confirm);
      expect(await row.findByText("Rejected")).toBeInTheDocument();
      expect(await row.findByText("Application rejected.")).toBeInTheDocument();
      expect(posts.calls("/decision")).toHaveLength(1);
      const heading = row.getByRole("heading", { name: fixture.programme.name, level: 3 });
      await waitFor(() => expect(heading).toHaveFocus(), T);
      for (const status of screen.getAllByRole("status")) {
        expect(status).not.toHaveTextContent(note);
        expect(status).not.toHaveTextContent(fixture.person.legalName);
      }
    } finally {
      posts.restore();
    }
  });

  it("accepts a pending match once", async () => {
    const fixture = setup();
    const match = seedMatch(seedApplication(fixture, "under_review"));
    const posts = observePosts();
    try {
      renderApp(route, { as: fixture.manager, modules: MODULES });
      const row = await openApplication("Under review");
      expect(await row.findByText("AI suggestion — a person decides")).toBeInTheDocument();
      const accept = await row.findByRole("button", { name: "Accept" });
      fireEvent.click(accept);
      fireEvent.click(accept);
      expect(await row.findByText("Accepted")).toBeInTheDocument();
      expect(await row.findByText("Suggestion accepted.")).toBeInTheDocument();
      expect(posts.calls(`/${match.id}/decision`)).toHaveLength(1);
      expect(row.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    } finally {
      posts.restore();
    }
  });

  it("shows the conflict when a stale match is accepted a second time", async () => {
    const fixture = setup();
    const match = seedMatch(seedApplication(fixture, "under_review"));
    renderApp(route, { as: fixture.manager, modules: MODULES });
    const row = await openApplication("Under review");
    const accept = await row.findByRole("button", { name: "Accept" });
    mockDb.aidEligibilityMatches[mockDb.aidEligibilityMatches.indexOf(match)] = {
      ...match,
      decision: "accepted",
      decidedByStaffProfileId: fixture.staff.id,
      decidedAt: new Date().toISOString(),
    };
    fireEvent.click(accept);
    expect(await row.findByRole("alert")).toHaveTextContent(
      "This request conflicts with an existing aid record. Refresh and check its status.",
    );
  });

  it.each(["guardian", "manager"] as const)("blocks every %s write offline", async (viewer) => {
    const fixture = setup();
    seedApplication(fixture, "draft");
    seedApplication(fixture, "submitted");
    seedMatch(seedApplication(fixture, "under_review"));
    const posts = observePosts();
    renderApp(route, { as: fixture[viewer], modules: MODULES });
    if (viewer === "manager") await openApplication("Under review");
    const names =
      viewer === "guardian" ? ["Apply", "Submit", "Withdraw"] : ["Approve", "Reject", "Accept"];
    for (const name of names) {
      expect((await screen.findAllByRole("button", { name })).length).toBeGreaterThan(0);
    }
    const reconnect = goOffline();
    try {
      for (const name of names) {
        for (const button of await screen.findAllByRole("button", { name })) {
          expect(button).toBeDisabled();
          expect(button).toHaveAccessibleDescription(/Connect to save/);
          fireEvent.click(button);
        }
      }
      if (viewer === "manager") {
        const row = await openApplication("Submitted");
        expect(await row.findByRole("button", { name: "Start review" })).toBeDisabled();
      }
      expect(posts.calls("/aid-")).toHaveLength(0);
    } finally {
      posts.restore();
      reconnect();
    }
  });
});
