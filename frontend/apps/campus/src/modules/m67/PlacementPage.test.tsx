import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/placement";
const title = "Placement & careers";
const T = { timeout: 5000 } as const;

const M67_PATHS = [
  "/recruiters",
  "/placement-drives",
  "/placement-applications",
  "/placement-offers",
  "/guidance-sessions",
  "/resume-reviews",
  "/job-matches",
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

describe("PlacementPage (M67)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M67")?.load();
  }, 20_000);

  it("shows all four tabs for Northbridge admin with CTC, Not disclosed, offers on open, sealed guidance notes, job matches and empty résumé reviews", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Drives", "Applications", "Guidance", "AI advice"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Drives tab: CTC range, min grade %, Not disclosed, and contact only when opened.
    const driveList = await screen.findByRole("list", { name: "Drives" }, T);
    const gradCard = (
      await within(driveList).findByText("Graduate technology drive", {}, T)
    ).closest("li")!;
    expect(within(gradCard).getByText(/45,000\.00/)).toBeVisible();
    expect(within(gradCard).getByText(/75%/)).toBeVisible();
    expect(within(gradCard).queryByText(/labs@example\.com/)).not.toBeInTheDocument();
    fireEvent.click(within(gradCard).getByRole("button", { name: "Show details" }));
    expect(within(gradCard).getByText(/Casey Birch/)).toBeVisible();
    expect(within(gradCard).getByText(/labs@example\.com/)).toBeVisible();

    const researchCard = within(driveList).getByText("Research careers drive").closest("li")!;
    expect(within(researchCard).getByText("Not disclosed")).toBeVisible();

    // Applications tab: opening an application loads its offer; no file ids rendered.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
    const appList = await screen.findByRole("list", { name: "Applications" }, T);
    const appItems = await within(appList).findAllByRole("listitem", {}, T);
    expect(appItems.length).toBe(7);
    const firstOfferBtn = within(appList).getAllByRole("button", { name: "Show offers" })[0]!;
    fireEvent.click(firstOfferBtn);
    const offerList = await screen.findByRole("list", { name: "Offers" }, T);
    expect(await within(offerList).findByText("Junior analyst", {}, T)).toBeVisible();
    expect(document.body.textContent).not.toContain("file-resume-");
    expect(document.body.textContent).not.toContain("file-offer-");

    // Guidance tab: notes show only after clicking "Show notes".
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
    const guidanceList = await screen.findByRole("list", { name: "Guidance" }, T);
    expect(await within(guidanceList).findByText("Interview practice", {}, T)).toBeVisible();
    expect(
      within(guidanceList).queryByText("Practised describing a project outcome."),
    ).not.toBeInTheDocument();
    const interviewCard = within(guidanceList).getByText("Interview practice").closest("li")!;
    fireEvent.click(within(interviewCard).getByRole("button", { name: "Show notes" }));
    expect(
      within(interviewCard).getByText("Practised describing a project outcome."),
    ).toBeVisible();

    // AI advice tab: résumé reviews empty for admin; job matches show Shown and Dismissed with AI label.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
    expect(await screen.findByText("No résumé reviews yet", {}, T)).toBeVisible();
    const matchList = await screen.findByRole("list", { name: "Job matches" }, T);
    expect(
      (await within(matchList).findAllByText("AI suggestion — a person decides", {}, T)).length,
    ).toBe(2);
    expect(within(matchList).getByText("Strong")).toBeVisible();
    expect(within(matchList).getByText("Weak")).toBeVisible();
    expect(within(matchList).getByText("Shown")).toBeVisible();
    expect(within(matchList).getByText("Dismissed")).toBeVisible();

    // Privacy & read-only checks.
    expect(document.title).not.toContain("Interview practice");
    expect(document.title).not.toContain("Practised describing");
    expect(
      screen.queryByRole("button", {
        name: /add|create|edit|delete|save|apply|withdraw|accept|decline|dismiss|decide|review/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows draft drive, blocked recruiter and pending job match to Riverside admin", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const driveList = await screen.findByRole("list", { name: "Drives" }, T);
    expect(await within(driveList).findByText("Creative pathways", {}, T)).toBeVisible();
    expect(within(driveList).getByText("Draft")).toBeVisible();

    const recruiterList = await screen.findByRole("list", { name: "Recruiters" }, T);
    const blockedRow = within(recruiterList).getByText("Pebblewing Works").closest("li")!;
    expect(within(blockedRow).getByText("Blocked")).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
    const matchList = await screen.findByRole("list", { name: "Job matches" }, T);
    expect(await within(matchList).findByText("Pending", {}, T)).toBeVisible();
    expect(within(matchList).getByText("Possible")).toBeVisible();
    expect(within(matchList).getByText("Not decided")).toBeVisible();
    expect(within(matchList).getByText("AI suggestion — a person decides")).toBeVisible();
  });

  it("scopes Northbridge learner to own applications, offers, guidance, résumé review and shown matches only", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
    const driveList = await screen.findByRole("list", { name: "Drives" }, T);
    expect(await within(driveList).findByText("Graduate technology drive", {}, T)).toBeVisible();
    expect(within(driveList).queryByText("Draft")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
    const appList = await screen.findByRole("list", { name: "Applications" }, T);
    const apps = await within(appList).findAllByRole("listitem", {}, T);
    expect(apps).toHaveLength(2);
    const gradApp = within(appList).getByText("Graduate technology drive").closest("li")!;
    fireEvent.click(within(gradApp).getByRole("button", { name: "Show offers" }));
    const offerList = await within(gradApp).findByRole("list", { name: "Offers" }, T);
    expect(await within(offerList).findByText("Offered", {}, T)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
    const guidanceList = await screen.findByRole("list", { name: "Guidance" }, T);
    expect(await within(guidanceList).findAllByRole("listitem", {}, T)).toHaveLength(1);
    expect(within(guidanceList).getByText("Interview practice")).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
    const reviewList = await screen.findByRole("list", { name: "Résumé reviews" }, T);
    expect(
      await within(reviewList).findByText("AI suggestion — a person decides", {}, T),
    ).toBeVisible();
    expect(within(reviewList).getByText(/Add a project outcome/)).toBeVisible();

    const matchList = await screen.findByRole("list", { name: "Job matches" }, T);
    expect(
      await within(matchList).findAllByText("AI suggestion — a person decides", {}, T),
    ).toHaveLength(1);
    expect(within(matchList).getByText("Shown")).toBeVisible();
    expect(within(matchList).queryByText("Dismissed")).not.toBeInTheDocument();
    expect(within(matchList).queryByText("Pending")).not.toBeInTheDocument();
  });

  it("shows active drives, no draft drives, no applications and only own guidance sessions to Riverside teacher", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const user = mockDb.users.find((row) => row.id === teacher.userId)!;
    const staff = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === TENANT.riverside && row.kind === "staff" && row.personId === user.personId,
    )!;
    const session = mockDb.guidanceSessions.find((row) => row.tenantId === TENANT.riverside)!;
    session.counsellorStaffProfileId = staff.id;
    mockDb.guidanceSessions.push({
      ...session,
      id: "guidance-other-staff",
      counsellorStaffProfileId: "staff-other",
      topic: "Other counsellor session",
    });

    renderApp(route, { as: teacher, modules: MODULES });
    const driveList = await screen.findByRole("list", { name: "Drives" }, T);
    expect(await within(driveList).findByText("Careers exploration", {}, T)).toBeVisible();
    expect(within(driveList).queryByText("Creative pathways")).not.toBeInTheDocument();
    expect(screen.queryByText("Pebblewing Works")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
    expect(await screen.findByText("No applications yet", {}, T)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
    const guidanceList = await screen.findByRole("list", { name: "Guidance" }, T);
    expect(await within(guidanceList).findByText("Choosing a course", {}, T)).toBeVisible();
    expect(within(guidanceList).queryByText("Other counsellor session")).not.toBeInTheDocument();
  });

  it("requests only /placement-drives and /recruiters on open, and other M67 paths only when opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Graduate technology drive", {}, T);
      expect(requested(fetch.mock.calls, "/placement-drives")).toBe(true);
      expect(requested(fetch.mock.calls, "/recruiters")).toBe(true);
      expect(requested(fetch.mock.calls, "/placement-applications")).toBe(false);
      expect(requested(fetch.mock.calls, "/placement-offers")).toBe(false);
      expect(requested(fetch.mock.calls, "/guidance-sessions")).toBe(false);
      expect(requested(fetch.mock.calls, "/resume-reviews")).toBe(false);
      expect(requested(fetch.mock.calls, "/job-matches")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/placement-applications")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/placement-offers")).toBe(false);

      const appList = await screen.findByRole("list", { name: "Applications" }, T);
      fireEvent.click(within(appList).getAllByRole("button", { name: "Show offers" })[0]!);
      await waitFor(() => expect(requested(fetch.mock.calls, "/placement-offers")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/guidance-sessions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/guidance-sessions")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/resume-reviews")).toBe(false);
      expect(requested(fetch.mock.calls, "/job-matches")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/resume-reviews")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/job-matches")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("denies a guardian without m67.placement.read and hides M67 on Little Steps (not entitled)", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const first = renderApp(route, {
        as: persona(TENANT.riverside, "guardian"),
        modules: MODULES,
      });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M67_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
      first.unmount();

      renderApp("/", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
