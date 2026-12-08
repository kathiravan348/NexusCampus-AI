import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/services/aid";
const title = "Scholarships & aid";

describe("AidPage (M87)", () => {
  it("shows open programmes and only linked learners' applications to a guardian", async () => {
    const as = persona(tenant, "guardian");
    const guardian = mockDb.users.find((row) => row.id === as.userId)!;
    const own = new Set(
      mockDb.guardianRelationships
        .filter((row) => row.guardianPersonId === guardian.personId)
        .map((row) => row.learnerPersonId),
    );
    const ownLearner = mockDb.learners.find(
      (row) => row.tenantId === tenant && own.has(row.personId),
    )!;
    const other = mockDb.learners.find((row) => row.tenantId === tenant && !own.has(row.personId))!;
    const ownPerson = mockDb.people.find((row) => row.id === ownLearner.personId)!;
    const otherPerson = mockDb.people.find((row) => row.id === other.personId)!;
    const programmes = mockDb.aidProgrammes.filter((row) => row.tenantId === tenant);
    const [open, closed] = programmes;
    Object.assign(open!, { active: true, opensOn: "2020-01-01", closesOn: "2099-12-31" });
    Object.assign(closed!, { active: true, opensOn: "2020-01-01", closesOn: "2020-12-31" });
    const application = mockDb.aidApplications.find((row) => row.tenantId === tenant)!;
    mockDb.aidApplications.push(
      { ...application, id: "aid-test-own", learnerId: ownLearner.id },
      { ...application, id: "aid-test-other", learnerId: other.id },
    );
    renderApp(route, { as, modules: MODULES });

    expect(await screen.findByRole("heading", { name: title, level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    const aidProgrammes = await screen.findByRole("list", { name: "Aid programmes" });
    expect(within(aidProgrammes).getByText(open!.name)).toBeInTheDocument();
    expect(within(aidProgrammes).getAllByText("Open").length).toBeGreaterThan(0);
    expect(within(aidProgrammes).queryByText(closed!.name)).not.toBeInTheDocument();
    const applications = await screen.findByRole("list", { name: "My applications" });
    expect(
      await within(applications).findAllByText(ownPerson.preferredName || ownPerson.legalName),
    ).not.toHaveLength(0);
    expect(
      within(applications).queryByText(otherPerson.preferredName || otherPerson.legalName),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Awards & sponsors" })).not.toBeInTheDocument();
  });

  it("shows a learner their own application", async () => {
    const as = persona(tenant, "learner");
    const user = mockDb.users.find((row) => row.id === as.userId)!;
    const learner = mockDb.learners.find(
      (row) => row.tenantId === tenant && row.personId === user.personId,
    )!;
    const person = mockDb.people.find((row) => row.id === user.personId)!;
    const application = mockDb.aidApplications.find((row) => row.tenantId === tenant)!;
    mockDb.aidApplications.push({
      ...application,
      id: "aid-test-for-learner",
      learnerId: learner.id,
    });
    renderApp(route, { as, modules: MODULES });
    const applications = await screen.findByRole("list", { name: "My applications" });
    for (const row of within(applications).getAllByRole("listitem")) {
      expect(await within(row).findByText(person.preferredName || person.legalName)).toBeVisible();
    }
  });

  it("shows only programmes and sponsors to staff with aid read access", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId !== tenant) continue;
      mockDb.roles[index] = {
        ...role,
        permissions: [
          ...role.permissions.filter((permission) => !permission.startsWith("m87.")),
          "m87.aid.read",
        ],
      };
    }
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      expect(await screen.findByRole("list", { name: "Aid programmes" })).toBeInTheDocument();
      expect(await screen.findByRole("list", { name: "Sponsors" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Awards & sponsors" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /^(All|My) applications$/ })).toBeNull();
      expect(
        fetch.mock.calls.some(([request]) => {
          const url = request instanceof Request ? request.url : String(request);
          const resource = new URL(url, "http://localhost").pathname.split("/").at(-1);
          return (
            !!resource?.startsWith("aid-") && !["aid-programmes", "aid-sponsors"].includes(resource)
          );
        }),
      ).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows awards, renewal checks, disbursements and sponsor reports to a manager", async () => {
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Awards & sponsors" }));
    const sections = ["Sponsors", "Awards", "Renewal checks", "Disbursements", "Sponsor reports"];
    for (const name of sections) {
      expect(await screen.findByRole("list", { name })).toBeInTheDocument();
    }
  });

  it("denies the route and hides the menu item without M87 access", async () => {
    const as = persona(tenant, "teacher");
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });
});
