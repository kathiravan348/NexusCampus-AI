import {
  mockDb,
  RESEARCH_ETHICS_APPROVAL,
  RESEARCH_PROJECT,
  roleId,
  TENANT,
  USER,
} from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { http } from "msw";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/academics/research";
const T = { timeout: 5000 } as const;
const title = "Research project for the endowment";
const details = "View project details";
const conflict = "The change conflicts with an existing record or its current status.";

function observePosts() {
  const fetch = vi.spyOn(globalThis, "fetch");
  return {
    restore: () => fetch.mockRestore(),
    count: () =>
      fetch.mock.calls.filter(([request, init]) => {
        const url = request instanceof Request ? request.url : String(request);
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        return method === "POST" && url.includes("/research-");
      }).length,
  };
}

async function openAction(label: string, scope = within(document.body)) {
  fireEvent.click(await scope.findByRole("button", { name: label }, T));
  return within(await screen.findByRole("dialog", { name: label }, T));
}

async function fill(scope: ReturnType<typeof within>, label: string, value: string) {
  fireEvent.change(await scope.findByLabelText(new RegExp(`^${label}`), {}, T), {
    target: { value },
  });
}

async function confirm(scope: ReturnType<typeof within>, name = "Confirm") {
  fireEvent.click(await scope.findByRole("button", { name }, T));
}

async function projectRow(name: string) {
  const heading = await screen.findByRole("heading", { name }, T);
  return within(heading.closest("li")!);
}

async function openEthics() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Ethics" }, T));
}
function statusText() {
  return screen
    .getAllByRole("status")
    .map((item) => item.textContent)
    .join(" ");
}

describe("M71 writes", () => {
  it("proposes and activates a project, records a grant submission, and validates the award", async () => {
    const posts = observePosts();
    const sponsor = "Fictional Research Sponsor";
    const reference = "Sponsor reference kept private";
    try {
      renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
      async function propose() {
        const form = await openAction("Propose project");
        await fill(form, "Project code", "NB-UI-2027");
        await fill(form, "Project title", title);
        await fill(form, "Start date", "2027-01-01");
        const picker = await form.findByLabelText<HTMLSelectElement>(
          /^Principal investigator/,
          {},
          T,
        );
        const investigator = Array.from(picker.options).find(({ value }) => value)!;
        fireEvent.change(picker, { target: { value: investigator.value } });
        await confirm(form, "Save");
      }
      await propose();
      expect(await screen.findByText("Project proposed.", {}, T)).toBeVisible();
      await propose();
      expect(await screen.findByText(conflict, {}, T)).toBeVisible();
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }, T));
      const row = await projectRow(title);
      fireEvent.click(await row.findByRole("button", { name: details }, T));
      const move = await openAction("Change status", row);
      await confirm(move);
      expect(await row.findByText("Project status updated.", {}, T)).toBeVisible();
      expect((await row.findAllByText("Active", { exact: true }, T)).length).toBeGreaterThan(0);
      const draft = await openAction("Draft grant", row);
      await fill(draft, "Sponsor", sponsor);
      await fill(draft, "Currency code", "USD");
      await fill(draft, "Requested amount", "500");
      await confirm(draft, "Save");
      expect(await row.findByText("Grant draft saved.", {}, T)).toBeVisible();
      const submission = await openAction("Record submission", row);
      expect(submission.getByText(/This app sends nothing/)).toBeVisible();
      await fill(submission, "Sponsor reference", reference);
      await confirm(submission);
      expect(await row.findByText("Grant submission recorded.", {}, T)).toBeVisible();
      const outcome = await openAction("Record outcome", row);
      await fill(outcome, "Awarded amount", "501");
      await fill(outcome, "Award date", "2027-02-01");
      await fill(outcome, "Funding start date", "2027-03-01");
      await fill(outcome, "Funding end date", "2027-05-01");
      const before = posts.count();
      await confirm(outcome, "Save");
      expect(await outcome.findByRole("alert", {}, T)).toHaveTextContent(
        "no higher than the requested amount",
      );
      expect(posts.count()).toBe(before);
      await fill(outcome, "Awarded amount", "499");
      await confirm(outcome, "Save");
      expect(await row.findByText("Grant outcome recorded.", {}, T)).toBeVisible();
      expect(await row.findByText("Awarded", { exact: true }, T)).toBeVisible();
      expect(row.queryByRole("button", { name: "Record outcome" })).not.toBeInTheDocument();
      expect(statusText()).not.toContain(reference);
      expect(statusText()).not.toContain(title);
    } finally {
      posts.restore();
    }
  });

  it("submits ethics, hides the team member’s decision, and records conditions after validation", async () => {
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbProposed)!;
    project.status = "active";
    const draft = mockDb.researchEthicsApprovals.find(
      (row) => row.id === RESEARCH_ETHICS_APPROVAL.nbDraft,
    )!;
    const posts = observePosts();
    const conditions = "Keep the confidential study results anonymized.";
    try {
      const admin = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
      await openEthics();
      const submitButton = await screen.findByRole(
        "button",
        { name: "Submit for ethics review" },
        T,
      );
      const draftRow = within(submitButton.closest("li")!);
      const submission = await openAction("Submit for ethics review", draftRow);
      await confirm(submission);
      expect(await screen.findByText("Ethics submission recorded.", {}, T)).toBeVisible();
      expect(await draftRow.findByText("Submitted", { exact: true }, T)).toBeVisible();
      expect(draftRow.queryByRole("button", { name: "Decide" })).not.toBeInTheDocument();
      admin.unmount();
      const role = mockDb.roles.find(({ id }) => id === roleId(tenant, "teacher"))!;
      role.permissions = [...role.permissions, "m71.ethics.decide"];
      renderApp(route, {
        as: { ...persona(tenant, "teacher"), userId: USER.nbMarcus },
        modules: MODULES,
      });
      await openEthics();
      const decision = await openAction("Decide");
      await fill(decision, "Ethics decision", "approved_with_conditions");
      const before = posts.count();
      await confirm(decision);
      expect(await decision.findByRole("alert", {}, T)).toHaveTextContent("Enter conditions");
      expect(posts.count()).toBe(before);
      await fill(decision, "Conditions", conditions);
      await fill(decision, "Valid from", "2027-02-01");
      await fill(decision, "Valid until", "2028-02-01");
      await confirm(decision);
      expect(await screen.findByText("Ethics decision recorded.", {}, T)).toBeVisible();
      expect(mockDb.researchEthicsApprovals.find(({ id }) => id === draft.id)).toMatchObject({
        status: "approved_with_conditions",
        conditions,
      });
      expect(statusText()).not.toContain(conditions);
      expect(statusText()).not.toContain(project.title);
    } finally {
      posts.restore();
    }
  });

  it.each(["inactive staff", "unavailable project"])(
    "blocks ethics decisions for %s",
    async (reason) => {
      const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbProposed)!;
      project.status = "active";
      const draft = mockDb.researchEthicsApprovals.find(
        ({ id }) => id === RESEARCH_ETHICS_APPROVAL.nbDraft,
      )!;
      Object.assign(draft, { status: "submitted", submittedAt: draft.updatedAt });
      const role = mockDb.roles.find(({ id }) => id === roleId(tenant, "teacher"))!;
      role.permissions = [...role.permissions, "m71.ethics.decide"];
      const user = mockDb.users.find(({ id }) => id === USER.nbMarcus)!;
      if (reason === "inactive staff") {
        for (const profile of mockDb.roleProfiles) {
          if (profile.personId === user.personId && profile.kind === "staff")
            profile.status = "inactive";
        }
      } else {
        server.use(
          http.get(
            `*/api/v1/research-projects/${project.id}`,
            () => new Response(null, { status: 404 }),
          ),
        );
      }
      renderApp(route, {
        as: { ...persona(tenant, "teacher"), userId: user.id },
        modules: MODULES,
      });
      await openEthics();
      const list = await screen.findByRole("list", { name: "Ethics" }, T);
      const badge = await within(list).findByText("Submitted", { exact: true }, T);
      const row = within(badge.closest("li")!);
      expect(
        await row.findByRole(
          "heading",
          { name: reason === "inactive staff" ? project.title : "Project details unavailable" },
          T,
        ),
      ).toBeVisible();
      expect(row.queryByRole("button", { name: "Decide" })).not.toBeInTheDocument();
    },
  );

  it("keeps cached data visible with disabled write controls and sends nothing offline", async () => {
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbProposed)!;
    const posts = observePosts();
    project.team = [{ ...project.team[1]!, role: "principal_investigator" }];
    const submitted = mockDb.researchGrants.find(
      (row) => row.projectId === project.id && row.status === "submitted",
    )!;
    mockDb.researchGrants.push({
      ...submitted,
      id: "test-research-draft-grant",
      status: "drafting",
      submittedAt: null,
      sponsorReference: null,
      providerKey: null,
    });
    const draft = mockDb.researchEthicsApprovals.find(
      (row) => row.id === RESEARCH_ETHICS_APPROVAL.nbDraft,
    )!;
    mockDb.researchEthicsApprovals.push({
      ...draft,
      id: "test-research-submitted-ethics",
      status: "submitted",
      submittedAt: draft.updatedAt,
    });
    const network = vi.spyOn(navigator, "onLine", "get");
    try {
      renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
      await openEthics();
      await screen.findByRole("button", { name: "Submit for ethics review" }, T);
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Projects" }, T));
      const row = await projectRow(project.title);
      fireEvent.click(await row.findByRole("button", { name: details }, T));
      const labels = [
        "Propose project",
        "Change status",
        "Draft grant",
        "Record submission",
        "Record outcome",
      ];
      for (const label of labels) await screen.findByRole("button", { name: label }, T);
      const proposal = await openAction("Propose project");
      network.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(await proposal.findByText("Connect to save", {}, T)).toBeVisible();
      const save = await proposal.findByRole("button", { name: "Save" }, T);
      expect(save).toBeDisabled();
      fireEvent.click(save);
      await confirm(proposal, "Cancel");
      await waitFor(
        () => expect(screen.getByRole("heading", { name: "Projects", level: 2 })).toHaveFocus(),
        T,
      );
      for (const label of labels) {
        const button = await screen.findByRole("button", { name: label }, T);
        expect(button).toBeDisabled();
        expect(button).toHaveAccessibleDescription("Connect to save");
        fireEvent.click(button);
      }
      await openEthics();
      for (const label of ["Submit for ethics review", "Decide"]) {
        const button = await screen.findByRole("button", { name: label }, T);
        expect(button).toBeDisabled();
        expect(button).toHaveAccessibleDescription("Connect to save");
        fireEvent.click(button);
      }
      expect(posts.count()).toBe(0);
    } finally {
      network.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
      posts.restore();
    }
  });
});
