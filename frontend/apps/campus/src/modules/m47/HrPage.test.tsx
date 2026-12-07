import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/people/hr";

describe("HrPage (M47)", () => {
  it("shows Riverside admin Staff, Positions, Recruitment and applicant detail", async () => {
    const { router } = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "HR & recruitment" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    // Staff tab
    expect(screen.getByRole("tab", { name: "Staff" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Positions" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Recruitment" })).toBeInTheDocument();

    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    expect(within(staffList).getAllByRole("listitem")).toHaveLength(3);
    expect(within(staffList).getByText(/Employee RV-001/)).toBeInTheDocument();
    expect(within(staffList).getByText("Staff member 2")).toBeInTheDocument();
    expect(within(staffList).getByText(/Employee RV-003/)).toBeInTheDocument();

    // Selecting a staff row shows onboarding section (empty for Riverside)
    const onboardingBtns = within(staffList).getAllByRole("button", { name: "Onboarding tasks" });
    fireEvent.click(onboardingBtns[0]!);
    expect(await within(staffList).findByText("No onboarding tasks yet")).toBeInTheDocument();

    // Positions tab
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Positions" }));
    const posList = await screen.findByRole("list", { name: "Approved positions" });
    expect(within(posList).getAllByRole("listitem")).toHaveLength(3);
    expect(within(posList).getByText("Subject Teacher")).toBeInTheDocument();
    expect(within(posList).getByText("2 of 3 filled")).toBeInTheDocument();
    expect(within(posList).getByText(/RV-LAB · Sciences · Fixed-term/)).toBeInTheDocument();
    expect(within(posList).getByText("Frozen")).toBeInTheDocument();

    // Recruitment tab
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Recruitment" }));
    const jobList = await screen.findByRole("list", { name: "Job posts" });
    expect(within(jobList).getAllByRole("listitem")).toHaveLength(2);
    expect(within(jobList).getByText("Subject Teacher — Secondary")).toBeInTheDocument();
    expect(within(jobList).getByText("AI-drafted")).toBeInTheDocument();
    expect(within(jobList).getByText(/Channels: demo/)).toBeInTheDocument();

    // Select job post → applicants list (no email/phone/sha256 in list)
    fireEvent.click(within(jobList).getAllByRole("button", { name: "View applicants" })[0]!);
    const appList = await screen.findByRole("list", { name: "Applicants" });
    expect(within(appList).getAllByRole("listitem")).toHaveLength(4);
    expect(within(appList).getByText("Hannah Brooks")).toBeInTheDocument();
    expect(screen.queryByText(/hannah\.brooks@applicants\.example\.edu/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\+91 900 000 0153/)).not.toBeInTheDocument();

    // Open Hannah Brooks → ApplicantDetail
    const hannahRow = within(appList).getByText("Hannah Brooks").closest("li")!;
    fireEvent.click(within(hannahRow).getByRole("button", { name: "View applicant" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Hannah Brooks" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Email: hannah.brooks@applicants.example.edu")).toBeInTheDocument();
    expect(screen.getByText("Phone: +91 900 000 0153")).toBeInTheDocument();
    expect(screen.getByText("CV: hannah-brooks-cv.pdf (250 KB)")).toBeInTheDocument();
    expect(screen.getByText(/^Keep until /)).toBeInTheDocument();
    // V-7: sha256 never rendered; no PII in URL or page title
    expect(screen.queryByText(/a0300000/)).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain("Hannah");

    // AI CV screening suggestion panel
    const suggestions = await screen.findByRole("list", { name: "CV screening suggestions" });
    expect(within(suggestions).getByText("AI suggestion — a person decides")).toBeInTheDocument();
    expect(within(suggestions).getByText("Accepted")).toBeInTheDocument();
    expect(within(suggestions).getByText("Bias check passed")).toBeInTheDocument();
    expect(within(suggestions).getByText("Match band: Strong")).toBeInTheDocument();
    expect(within(suggestions).getByText("Subject qualification")).toBeInTheDocument();
    expect(within(suggestions).getByText(/^Decided by .+ on /)).toBeInTheDocument();

    // Interviews and offers
    const interviews = await screen.findByRole("list", { name: "Interviews" });
    expect(within(interviews).getByText("In person")).toBeInTheDocument();
    expect(within(interviews).getByText("Scheduled")).toBeInTheDocument();

    const offers = await screen.findByRole("list", { name: "Offers" });
    expect(within(offers).getByText("Draft")).toBeInTheDocument();
    expect(within(offers).getByText("Subject Teacher")).toBeInTheDocument();

    // Back to applicants and open David Okafor (done interview with Hire recommendation, sent offer)
    fireEvent.click(screen.getByRole("button", { name: "Back to applicants" }));
    const appListAgain = await screen.findByRole("list", { name: "Applicants" });
    const davidRow = within(appListAgain).getByText("David Okafor").closest("li")!;
    fireEvent.click(within(davidRow).getByRole("button", { name: "View applicant" }));
    expect(await screen.findByText("Recommendation: Hire")).toBeInTheDocument();
    expect(await screen.findByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Withdrawn")).toBeInTheDocument();
  });

  it("lists onboarding tasks when a staff row with tasks is selected", async () => {
    renderApp(route, { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
    const staffList = await screen.findByRole("list", { name: "Staff employment records" });
    const arjunRow = within(staffList)
      .getByText(/Employee LS-002/)
      .closest("li")!;
    fireEvent.click(within(arjunRow).getByRole("button", { name: "Onboarding tasks" }));

    const tasks = await within(arjunRow).findByRole("list", { name: "Onboarding tasks" });
    expect(within(tasks).getAllByRole("listitem")).toHaveLength(6);
    expect(
      within(tasks).getByText("Verify identity and qualification documents"),
    ).toBeInTheDocument();
    expect(within(tasks).getByText("Complete child safeguarding orientation")).toBeInTheDocument();
    expect(within(tasks).getAllByText("Done")).toHaveLength(2);
    expect(within(tasks).getAllByText("Pending")).toHaveLength(4);
  });

  it("hides M47 from a Riverside teacher in the menu and blocks the route", async () => {
    const teacher = persona(TENANT.riverside, "teacher");
    const home = renderApp("/", { as: teacher, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByRole("link", { name: "HR & recruitment" })).not.toBeInTheDocument();
    home.unmount();

    renderApp(route, { as: teacher, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });

  it("hides Recruitment tab without m47.recruitment.read permission", async () => {
    for (let i = 0; i < mockDb.roles.length; i += 1) {
      const role = mockDb.roles[i]!;
      if (role.tenantId === TENANT.riverside) {
        mockDb.roles[i] = {
          ...role,
          permissions: role.permissions.filter((p) => p !== "m47.recruitment.read"),
        };
      }
    }
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Staff" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Positions" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Recruitment" })).not.toBeInTheDocument();
  });

  it("shows empty states for a tenant with no M47 rows", async () => {
    const drop = <T extends { readonly tenantId: string }>(rows: T[]) => {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i]!.tenantId === TENANT.riverside) rows.splice(i, 1);
      }
    };
    drop(mockDb.staffEmployments);
    drop(mockDb.positions);
    drop(mockDb.jobPosts);

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByText("No staff records yet")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Positions" }));
    expect(await screen.findByText("No positions yet")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Recruitment" }));
    expect(await screen.findByText("No job posts yet")).toBeInTheDocument();
  });

  it("keeps cached staff offline with Last synced and shows Connect to load more", async () => {
    const admin = persona(TENANT.riverside, "admin");
    const db = freshDb();
    const initial = renderApp(route, { as: admin, modules: MODULES, db });
    expect(await screen.findByText(/Employee RV-001/)).toBeInTheDocument();

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: admin.tenantId, userId: admin.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("staff-employments"),
          ),
        ).toBe(true);
      },
      { timeout: 5000 },
    );
    initial.unmount();

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: admin, modules: MODULES, db });
      expect(await screen.findByText(/Employee RV-001/)).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

      // Uncached onboarding tasks show "Connect to load more"
      const staffList = screen.getByRole("list", { name: "Staff employment records" });
      fireEvent.click(within(staffList).getAllByRole("button", { name: "Onboarding tasks" })[0]!);
      expect(await within(staffList).findByText("Connect to load more")).toBeInTheDocument();

      // Uncached Recruitment tab shows "Connect to load more"
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Recruitment" }));
      expect(await screen.findByText("Connect to load more")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
