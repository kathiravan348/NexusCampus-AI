import { PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX } from "@nexus/contracts";
import {
  ACCREDITATION_CRITERION,
  ACCREDITATION_EVIDENCE_LINK,
  ACCREDITATION_FRAMEWORK,
  ACCREDITATION_SELF_STUDY_REPORT,
  mockDb,
  RESEARCH_PROJECT,
  TENANT,
} from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/operations/accreditation";
const title = "Accreditation & inspection";
const T = { timeout: 5000 } as const;

async function openRow(name: string, button: string) {
  const heading = await screen.findByRole("heading", { name }, T);
  const row = within(heading.closest("li")!);
  fireEvent.click(await row.findByRole("button", { name: button }, T));
  return row;
}

async function openReports() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Self-study reports" }, T));
}

function reconnect() {
  act(() => window.dispatchEvent(new Event("offline")));
  act(() => window.dispatchEvent(new Event("online")));
}

function fixtureReport(reportId: string) {
  return mockDb.accreditationSelfStudyReports.find(({ id }) => id === reportId)!;
}

function fixtureEvidence(evidenceId: string) {
  return mockDb.accreditationEvidenceLinks.find(({ id }) => id === evidenceId)!;
}

function wasPosted([request, init]: Parameters<typeof fetch>) {
  return (init?.method ?? (request instanceof Request ? request.method : "GET")) === "POST";
}

function enableRiversideAccreditation() {
  // The mock plan marks Riverside as a group. Enable M72 for its K-12 school in these tests.
  mockDb.entitlements.push({
    tenantId: TENANT.riverside,
    moduleId: "M72",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

describe("AccreditationPage (M72)", () => {
  it("shows a K-12 reader active frameworks, accepted evidence and approved reports", async () => {
    enableRiversideAccreditation();
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    expect(screen.queryByText("Prior School Inspection Framework")).not.toBeInTheDocument();
    const detail = await openRow("School Inspection Readiness Framework", "View criteria");
    const criteria = await detail.findByRole("list", { name: "Criteria" }, T);
    const parent = await within(criteria).findByRole(
      "heading",
      { name: /Quality of Education/ },
      T,
    );
    expect(
      await within(parent.closest("li")!).findByRole("heading", { name: /^1\.1/ }, T),
    ).toBeVisible();
    const position = fixtureEvidence(ACCREDITATION_EVIDENCE_LINK.rvPosition);
    const evidence = await detail.findByText(position.summary, {}, T);
    expect(within(evidence.closest("li")!).getByText("Staff position")).toBeVisible();
    expect(detail.queryByRole("link")).not.toBeInTheDocument();
    expect(detail.queryByText("Proposed", { exact: true })).not.toBeInTheDocument();
    expect(
      detail.queryByRole("button", { name: /^(Link evidence|Accept|Reject)$/ }),
    ).not.toBeInTheDocument();

    await openReports();
    const row = await openRow("Inspection 2026-27", "View sections");
    expect(await row.findByText("AI draft", {}, T)).toBeVisible();
    expect(row.getByText(/^Approved by/)).toBeVisible();
    expect(row.queryByRole("button", { name: /Edit section|Approve/ })).not.toBeInTheDocument();
  });

  it("labels a file reference without rendering a link to it", async () => {
    enableRiversideAccreditation();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const detail = await openRow("School Inspection Readiness Framework", "View criteria");
    const evidence = within((await detail.findByText("File evidence", {}, T)).closest("li")!);
    expect(evidence.getByText("Proposed")).toBeVisible();
    expect(evidence.queryByRole("link")).not.toBeInTheDocument();
  });

  it("names a retired framework on an approved reader report", async () => {
    enableRiversideAccreditation();
    const report = fixtureReport(ACCREDITATION_SELF_STUDY_REPORT.rvApproved);
    report.frameworkId = ACCREDITATION_FRAMEWORK.rvRetired;
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await openReports();
    expect(
      await screen.findByText("Framework: Prior School Inspection Framework", {}, T),
    ).toBeVisible();
  });

  it("pages children within their parent criterion", async () => {
    const child = mockDb.accreditationCriteria.find(
      ({ id }) => id === ACCREDITATION_CRITERION.heCurrMap,
    )!;
    for (let index = 0; index < PAGE_SIZE_DEFAULT; index++) {
      mockDb.accreditationCriteria.push({
        ...child,
        id: `acr-ui-child-${index}`,
        code: `1.${index + 2}`,
        title: `Additional curriculum criterion ${index}`,
        sortOrder: index + 10,
      });
    }
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: "View criteria" }, T));
    const heading = await screen.findByRole(
      "heading",
      { name: /Curriculum and Programme Outcomes/ },
      T,
    );
    const parent = within(heading.closest("li")!);
    expect(
      await parent.findByRole("heading", { name: /Programme Outcome Alignment/ }, T),
    ).toBeVisible();
    const last = new RegExp(`Additional curriculum criterion ${PAGE_SIZE_DEFAULT - 1}$`);
    expect(parent.queryByRole("heading", { name: last })).not.toBeInTheDocument();
    fireEvent.click(await parent.findByRole("button", { name: "Next page" }, T));
    expect(await parent.findByRole("heading", { name: last }, T)).toBeVisible();
    expect(heading).toBeVisible();
  });

  it("disables eligible report approval and return to drafting when offline", async () => {
    const report = fixtureReport(ACCREDITATION_SELF_STUDY_REPORT.nbDrafting);
    report.status = "in_review";
    const network = vi.spyOn(navigator, "onLine", "get");
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await openReports();
      const row = await openRow(report.cycleLabel, "View sections");
      const controls = await Promise.all(
        ["Return to drafting", "Approve"].map((name) => row.findByRole("button", { name }, T)),
      );
      for (const button of controls) expect(button).toBeEnabled();
      network.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      for (const button of controls) {
        expect(button).toBeDisabled();
        expect(button).toHaveAccessibleDescription("Connect to save");
        fireEvent.click(button);
      }
      expect(fetch.mock.calls.some(wasPosted)).toBe(false);
    } finally {
      fetch.mockRestore();
      network.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("clears a second-page source selection when the first page loses access", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbActive)!;
    for (let index = 0; index < PAGE_SIZE_MAX; index++) {
      mockDb.researchProjects.unshift({
        ...project,
        id: `rpr-ui-denial-${index}`,
        code: `UI-DENIAL-${index}`,
      });
    }
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await openRow("Higher Education Quality Assurance Framework", "View criteria");
      fireEvent.click((await screen.findAllByRole("button", { name: "Link evidence" }, T))[0]!);
      const form = within(await screen.findByRole("dialog", { name: "Link evidence" }, T));
      fireEvent.change(await form.findByRole("combobox", { name: "Source type" }, T), {
        target: { value: "research_project" },
      });
      fireEvent.click(await form.findByRole("button", { name: "Next page" }, T));
      fireEvent.change(await form.findByRole("combobox", { name: "Source record" }, T), {
        target: { value: RESEARCH_PROJECT.nbActive },
      });
      fireEvent.change(await form.findByLabelText(/^Evidence summary/, {}, T), {
        target: { value: "A selected source awaiting save" },
      });
      const save = await form.findByRole("button", { name: "Save" }, T);
      expect(save).toBeEnabled();
      server.use(
        http.get("*/api/v1/research-projects", ({ request }) => {
          if (new URL(request.url).searchParams.get("page") !== "2")
            return new Response(null, { status: 403 });
        }),
      );
      reconnect();
      const retry = await form.findByRole("button", { name: "Try again" }, T);
      expect(save).toBeDisabled();
      fireEvent.submit(save.closest("form")!);
      server.resetHandlers();
      fireEvent.click(retry);
      expect(await form.findByRole("combobox", { name: "Source record" }, T)).toHaveValue("");
      expect(save).toBeDisabled();
      expect(fetch.mock.calls.some(wasPosted)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("hides cached evidence, report text and writes after a refetch is denied", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    await openRow("Higher Education Quality Assurance Framework", "View criteria");
    const evidence = fixtureEvidence(ACCREDITATION_EVIDENCE_LINK.nbPublication);
    expect(await screen.findByText(evidence.summary, {}, T)).toBeVisible();
    server.use(
      http.get("*/api/v1/accreditation-evidence-links", () => new Response(null, { status: 403 })),
    );
    reconnect();
    await waitFor(() => expect(screen.queryByText(evidence.summary)).not.toBeInTheDocument(), T);
    await waitFor(
      () => expect(screen.queryByRole("button", { name: "Link evidence" })).not.toBeInTheDocument(),
      T,
    );

    const report = fixtureReport(ACCREDITATION_SELF_STUDY_REPORT.nbDrafting);
    await openReports();
    const row = await openRow(report.cycleLabel, "View sections");
    const body = report.sections[0]!.body;
    expect(await row.findByText(body, {}, T)).toBeVisible();
    server.use(
      http.get("*/api/v1/accreditation-criteria", () => new Response(null, { status: 403 })),
    );
    reconnect();
    await waitFor(() => expect(screen.queryByText(body)).not.toBeInTheDocument(), T);
    expect(screen.queryByRole("button", { name: "Edit section" })).not.toBeInTheDocument();
  });

  it("keeps the previous-page button focusable after a report page fails", async () => {
    const report = fixtureReport(ACCREDITATION_SELF_STUDY_REPORT.nbSubmitted);
    for (let index = 0; index < PAGE_SIZE_DEFAULT; index++) {
      mockDb.accreditationSelfStudyReports.push({
        ...report,
        id: `ass-ui-page-${index}`,
        cycleLabel: `Report ${index}`,
      });
    }
    server.use(
      http.get("*/api/v1/accreditation-self-study-reports", ({ request }) => {
        if (new URL(request.url).searchParams.get("page") === "2")
          return new Response(null, { status: 500 });
      }),
    );
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    await openReports();
    expect(await screen.findByRole("heading", { name: report.cycleLabel }, T)).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Next page" }, T));
    expect(await screen.findByRole("button", { name: "Try again" }, T)).toBeVisible();
    const previous = await screen.findByRole("button", { name: "Previous page" }, T);
    previous.focus();
    expect(previous).toHaveFocus();
    fireEvent.click(previous, { detail: 0 });
    expect(await screen.findByRole("heading", { name: report.cycleLabel }, T)).toBeVisible();
  });

  it("hides draft frameworks and reports and proposed evidence from an HE reader", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: "View criteria" }, T));
    const accepted = fixtureEvidence(ACCREDITATION_EVIDENCE_LINK.nbOutcomeFramework);
    const proposed = fixtureEvidence(ACCREDITATION_EVIDENCE_LINK.nbPublication);
    expect(await screen.findByText(accepted.summary, {}, T)).toBeVisible();
    expect(screen.queryByText(proposed.summary)).not.toBeInTheDocument();
    expect(screen.queryByText(/Computing Programme Accreditation/)).not.toBeInTheDocument();
    await openReports();
    expect(await screen.findByRole("heading", { name: "Cycle 2026-27" }, T)).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Computing Pilot 2026-27" }),
    ).not.toBeInTheDocument();
  });

  it("denies direct navigation and hides the menu without M72 permission", async () => {
    enableRiversideAccreditation();
    const as = persona(TENANT.riverside, "guardian");
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    const nav = await screen.findByRole("navigation", { name: "Main navigation" }, T);
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
  });
});
