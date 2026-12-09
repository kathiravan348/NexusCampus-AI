import { PAGE_SIZE_DEFAULT } from "@nexus/contracts";
import { mockDb, RESEARCH_PROJECT, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/academics/research";
const title = "Research & grants";
const T = { timeout: 5000 } as const;

describe("ResearchPage (M71)", () => {
  it("shows projects, grants and publications to readers without requesting ethics or budgets", async () => {
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbActive)!;
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );
      const heading = await screen.findByRole("heading", { name: project.title }, T);
      const row = within(heading.closest("li")!);
      fireEvent.click(await row.findByRole("button", { name: "View project details" }, T));
      expect(await row.findByRole("list", { name: "Research team" }, T)).toBeVisible();
      expect(await row.findByRole("list", { name: "Grants" }, T)).toBeVisible();
      const publications = await row.findByRole("list", { name: "Publications" }, T);
      expect(within(publications).queryByRole("link")).not.toBeInTheDocument();
      for (const learnerId of project.learnerIds)
        expect(row.queryByText(learnerId)).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Ethics" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Propose project" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Draft grant" })).not.toBeInTheDocument();
      const urls = fetch.mock.calls.map(([request]) =>
        request instanceof Request ? request.url : String(request),
      );
      expect(urls.some((url) => /research-(ethics-approvals|budget-lines)/.test(url))).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("opens later project pages through the existing page envelope", async () => {
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbActive)!;
    for (let index = 0; index < PAGE_SIZE_DEFAULT; index++) {
      mockDb.researchProjects.unshift({
        ...project,
        id: `research-page-${index}`,
        code: `RP-${index}`,
        title: `Research page row ${index}`,
      });
    }
    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "Research page row 0" }, T)).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Next page" }, T));
    expect(await screen.findByRole("heading", { name: project.title }, T)).toBeVisible();
  });

  it("can reach later grant, budget and publication pages inside a project", async () => {
    const project = mockDb.researchProjects.find(({ id }) => id === RESEARCH_PROJECT.nbActive)!;
    const grant = mockDb.researchGrants.find(({ projectId }) => projectId === project.id)!;
    const budget = mockDb.researchBudgetLines.find(({ grantId }) => grantId === grant.id)!;
    const publication = mockDb.researchPublications.find(
      ({ projectId }) => projectId === project.id,
    )!;
    for (let index = 0; index < PAGE_SIZE_DEFAULT; index++) {
      mockDb.researchGrants.push({
        ...grant,
        id: `paged-grant-${index}`,
        sponsorName: `Paged sponsor ${index}`,
      });
      mockDb.researchBudgetLines.push({
        ...budget,
        id: `paged-budget-${index}`,
        label: `Paged budget ${index}`,
      });
      mockDb.researchPublications.push({
        ...publication,
        id: `paged-publication-${index}`,
        title: `Paged publication ${index}`,
      });
    }
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const projectHeading = await screen.findByRole("heading", { name: project.title }, T);
    const projectRow = within(projectHeading.closest("li")!);
    fireEvent.click(await projectRow.findByRole("button", { name: "View project details" }, T));
    const sponsorHeading = await projectRow.findByRole("heading", { name: grant.sponsorName }, T);
    const sponsorRow = within(sponsorHeading.closest("li")!);
    fireEvent.click(await sponsorRow.findByRole("button", { name: "Next page" }, T));
    expect(
      await sponsorRow.findByText(`Paged budget ${PAGE_SIZE_DEFAULT - 1}`, {}, T),
    ).toBeVisible();

    const grantList = await projectRow.findByRole("list", { name: "Grants" }, T);
    const grantSection = within(grantList.closest("section")!);
    const grantPager = grantSection.getAllByRole("navigation", { name: "Pagination" }).at(-1)!;
    fireEvent.click(within(grantPager).getByRole("button", { name: "Next page" }));
    expect(
      await grantSection.findByRole(
        "heading",
        { name: `Paged sponsor ${PAGE_SIZE_DEFAULT - 1}` },
        T,
      ),
    ).toBeVisible();

    const publicationList = await projectRow.findByRole("list", { name: "Publications" }, T);
    const publicationSection = within(publicationList.closest("section")!);
    fireEvent.click(await publicationSection.findByRole("button", { name: "Next page" }, T));
    expect(
      await publicationSection.findByRole(
        "heading",
        { name: `Paged publication ${PAGE_SIZE_DEFAULT - 1}` },
        T,
      ),
    ).toBeVisible();
  });

  it("denies the route and hides the menu without M71 research read permission", async () => {
    const as = persona(tenant, "guardian");
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" }, T);
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });
});
