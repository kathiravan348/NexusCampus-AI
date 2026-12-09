import { PAGE_SIZE_MAX } from "@nexus/contracts";
import {
  ACCREDITATION_CRITERION,
  ACCREDITATION_EVIDENCE_LINK,
  ACCREDITATION_SELF_STUDY_REPORT,
  mockDb,
  RESEARCH_PROJECT,
  TENANT,
} from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/operations/accreditation";
const tenant = TENANT.northbridge;
const T = { timeout: 5000 } as const;

function observeRequests() {
  const fetch = vi.spyOn(globalThis, "fetch");
  function requests(method: string) {
    return fetch.mock.calls.flatMap(([request, init]) => {
      const url = request instanceof Request ? request.url : String(request);
      const actual = init?.method ?? (request instanceof Request ? request.method : "GET");
      return actual === method ? [new URL(url).pathname] : [];
    });
  }
  return { requests, restore: () => fetch.mockRestore() };
}

async function openFramework() {
  const heading = await screen.findByRole(
    "heading",
    { name: "Higher Education Quality Assurance Framework" },
    T,
  );
  const row = within(heading.closest("li")!);
  fireEvent.click(await row.findByRole("button", { name: "View criteria" }, T));
  return row;
}

async function openReport() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Self-study reports" }, T));
  const heading = await screen.findByRole("heading", { name: "Computing Pilot 2026-27" }, T);
  const row = within(heading.closest("li")!);
  fireEvent.click(await row.findByRole("button", { name: "View sections" }, T));
  return row;
}

async function openAction(scope: ReturnType<typeof within>, name: string) {
  fireEvent.click(await scope.findByRole("button", { name }, T));
  return within(await screen.findByRole("dialog", { name }, T));
}

async function click(scope: ReturnType<typeof within>, name: string) {
  fireEvent.click(await scope.findByRole("button", { name }, T));
}

function seedDraftSections() {
  const report = mockDb.accreditationSelfStudyReports.find(
    ({ id }) => id === ACCREDITATION_SELF_STUDY_REPORT.nbDrafting,
  )!;
  const criterion = mockDb.accreditationCriteria.find(
    ({ id }) => id === ACCREDITATION_CRITERION.nbDraftLabs,
  )!;
  const other = {
    ...criterion,
    id: "acr-nb-ui-second",
    code: "2",
    title: "Assessment quality",
    sortOrder: 2,
  };
  mockDb.accreditationCriteria.push(other, {
    ...criterion,
    id: "acr-nb-ui-third",
    code: "3",
    title: "Course outcomes",
    sortOrder: 3,
  });
  const section = report.sections[0]!;
  report.sections = [
    { ...section, aiDrafted: true },
    {
      ...section,
      criterionId: other.id,
      aiDrafted: true,
      body: "AI draft awaiting a person’s review.",
    },
  ];
  return section.body;
}

describe("M72 online writes", () => {
  it("links authorised research evidence and records one human decision on an AI suggestion", async () => {
    const as = persona(tenant, "admin");
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbActive)!;
    mockDb.researchProjects.unshift(
      ...Array.from({ length: PAGE_SIZE_MAX }, (_, index) => ({
        ...project,
        id: `rpr-ui-source-${index}`,
        code: `UI-SOURCE-${index}`,
      })),
    );
    const assigned = new Set(
      mockDb.roleAssignments
        .filter(({ userId }) => userId === as.userId)
        .map(({ roleId }) => roleId),
    );
    for (const role of mockDb.roles.filter(({ id }) => assigned.has(id))) {
      role.permissions = role.permissions.filter((code) => code !== "m47.staff.read");
    }
    const requests = observeRequests();
    const summary = "Evidence summary added by a person";
    try {
      renderApp(route, { as, modules: MODULES });
      const framework = await openFramework();
      const criterion = await framework.findByRole(
        "heading",
        { name: /Peer-Reviewed Publications and Projects/ },
        T,
      );
      const row = within(criterion.closest("li")!);
      const form = await openAction(row, "Link evidence");
      const kind = await form.findByRole("combobox", { name: "Source type" }, T);
      expect(form.queryByRole("option", { name: "Staff position" })).not.toBeInTheDocument();
      expect(requests.requests("GET").some((path) => path.endsWith("/research-projects"))).toBe(
        false,
      );
      fireEvent.change(kind, { target: { value: "research_project" } });
      await click(form, "Next page");
      const record = await form.findByRole("combobox", { name: "Source record" }, T);
      expect(
        within(record).getByRole("option", { name: `${project.code} · ${project.title}` }),
      ).toHaveValue(project.id);
      fireEvent.change(record, { target: { value: RESEARCH_PROJECT.nbActive } });
      await click(form, "Save");
      expect(
        await form.findByText("Enter an evidence summary of 1 to 500 characters.", {}, T),
      ).toBeVisible();
      expect(requests.requests("POST")).toEqual([]);
      fireEvent.change(await form.findByLabelText(/^Evidence summary/, {}, T), {
        target: { value: summary },
      });
      await click(form, "Save");
      expect(await row.findByText("Evidence linked.", {}, T)).toBeVisible();
      expect(await row.findByText(summary, {}, T)).toBeVisible();
      await waitFor(
        () => expect(row.getByRole("button", { name: "Link evidence" })).toHaveFocus(),
        T,
      );
      expect(
        requests
          .requests("GET")
          .some((path) =>
            /\/(research-publications|positions|lesson-plans|outcome-frameworks|assets|programs)$/.test(
              path,
            ),
          ),
      ).toBe(false);

      const proposed = mockDb.accreditationEvidenceLinks.find(
        ({ id }) => id === ACCREDITATION_EVIDENCE_LINK.nbPublication,
      )!;
      const item = await row.findByText(proposed.summary, {}, T);
      const evidence = within(item.closest("li")!);
      expect(evidence.getByText("AI suggestion")).toBeVisible();
      await click(await openAction(evidence, "Accept"), "Confirm");
      expect(await evidence.findByText("Accepted", {}, T)).toBeVisible();
      expect(await evidence.findByText("Evidence review recorded.", {}, T)).toBeVisible();
      expect(evidence.queryByRole("button", { name: /^(Accept|Reject)$/ })).not.toBeInTheDocument();
      expect(requests.requests("POST")).toHaveLength(2);
      expect(
        screen
          .getAllByRole("status")
          .map((node) => node.textContent)
          .join(" "),
      ).not.toContain(summary);
    } finally {
      requests.restore();
    }
  });

  it("edits and adds sections, then requires human review before approval", async () => {
    const original = seedDraftSections();
    const body = "Edited by a person\n<script>private section body</script>";
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const report = await openReport();
    const first = await report.findByText(original, {}, T);
    const section = within(first.closest("li")!);
    const edit = await openAction(section, "Edit section");
    fireEvent.change(await edit.findByLabelText(/^Section text/, {}, T), {
      target: { value: body },
    });
    await click(edit, "Save");
    const saved = await section.findByText("Section saved.", {}, T);
    expect(saved).toBeVisible();
    expect(section.getByText(/Edited by a person/)).toHaveTextContent(
      "<script>private section body</script>",
    );
    expect(section.queryByText("AI draft")).not.toBeInTheDocument();

    const add = await openAction(report, "Add section");
    fireEvent.change(await add.findByRole("combobox", { name: "Criterion" }, T), {
      target: { value: "acr-nb-ui-third" },
    });
    fireEvent.change(await add.findByLabelText(/^Section text/, {}, T), {
      target: { value: "New human-written section" },
    });
    await click(add, "Save");
    expect(await report.findByText("New human-written section", {}, T)).toBeVisible();

    await click(await openAction(report, "Send for review"), "Confirm");
    await click(await openAction(report, "Return to drafting"), "Confirm");
    expect(await section.findByRole("button", { name: "Edit section" }, T)).toBeEnabled();
    await click(await openAction(report, "Send for review"), "Confirm");
    const approve = await report.findByRole("button", { name: "Approve" }, T);
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription("Review every AI draft first");
    const draft = await report.findByText("AI draft awaiting a person’s review.", {}, T);
    await click(await openAction(within(draft.closest("li")!), "Mark reviewed"), "Confirm");
    await waitFor(() => expect(approve).toBeEnabled(), T);
    await click(await openAction(report, "Approve"), "Confirm");
    expect(await report.findByText("Approved", {}, T)).toBeVisible();
    expect(
      report.queryByRole("button", {
        name: /^(Add section|Edit section|Mark reviewed|Send for review|Return to drafting|Approve)$/,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole("status")
        .map((node) => node.textContent)
        .join(" "),
    ).not.toContain("private section body");
  });

  it("keeps cached records readable and disables every change offline", async () => {
    seedDraftSections();
    const { requests, restore } = observeRequests();
    const network = vi.spyOn(navigator, "onLine", "get");
    try {
      const as = persona(tenant, "admin");
      const { db } = renderApp(route, { as, modules: MODULES });
      const framework = await openFramework();
      expect(
        (await framework.findAllByRole("button", { name: "Accept" }, T)).length,
      ).toBeGreaterThan(0);
      const evidence = mockDb.accreditationEvidenceLinks.find(
        ({ id }) => id === ACCREDITATION_EVIDENCE_LINK.nbPublication,
      )!;
      const proposed = await framework.findByText(evidence.summary, {}, T);
      const confirm = await openAction(within(proposed.closest("li")!), "Accept");
      network.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(await confirm.findByText("Connect to save", {}, T)).toBeVisible();
      const confirmButton = await confirm.findByRole("button", { name: "Confirm" }, T);
      expect(confirmButton).toBeDisabled();
      fireEvent.click(confirmButton);
      await click(confirm, "Cancel");
      for (const name of ["Link evidence", "Accept", "Reject"]) {
        for (const button of await framework.findAllByRole("button", { name }, T)) {
          expect(button).toBeDisabled();
          expect(button).toHaveAccessibleDescription("Connect to save");
          fireEvent.click(button);
        }
      }
      network.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      const report = await openReport();
      const draftText = "AI draft awaiting a person’s review.";
      expect(await report.findByText(draftText, {}, T)).toBeVisible();
      await waitFor(async () => {
        const snapshot = await getCached(db, as, PERSIST_CACHE_KEY);
        const data = JSON.stringify(snapshot?.data);
        expect(data).toContain("Course outcomes");
        expect(data).not.toContain(draftText);
        expect(data).not.toContain(evidence.summary);
      }, T);
      network.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(report.getByText(draftText)).toBeVisible();
      for (const name of ["Add section", "Edit section", "Mark reviewed", "Send for review"]) {
        for (const button of await report.findAllByRole("button", { name }, T)) {
          expect(button).toBeDisabled();
          expect(button).toHaveAccessibleDescription("Connect to save");
          fireEvent.click(button);
        }
      }
      expect(requests("POST")).toEqual([]);
    } finally {
      network.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
      restore();
    }
  });
});
