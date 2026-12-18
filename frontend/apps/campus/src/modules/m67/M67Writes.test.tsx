import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/placement";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M67 manager and match-decision writes", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M67")?.load();
  }, 20_000);

  it("lets a Northbridge admin manage recruiters, drives, rounds, offers, guidance and job matches, and disables writes offline", async () => {
    const nbDrive =
      mockDb.placementDrives.find(
        (d) => d.tenantId === TENANT.northbridge && d.rounds.length >= 2,
      ) ?? mockDb.placementDrives.find((d) => d.tenantId === TENANT.northbridge)!;
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const nbPerson = mockDb.people.find((p) => p.id === nbLearner.personId)!;
    const learnerName = nbPerson.preferredName ?? nbPerson.legalName;

    // Seed two applications for deterministic round-result transitions and a pending job match.
    mockDb.placementApplications.unshift(
      {
        id: "app-nb-flow",
        tenantId: TENANT.northbridge,
        driveId: nbDrive.id,
        learnerId: nbLearner.id,
        resumeFileId: "file-resume-flow",
        currentRound: 0,
        status: "applied",
        decidedByStaffProfileId: null,
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-18T12:00:00Z",
      },
      {
        id: "app-nb-reject",
        tenantId: TENANT.northbridge,
        driveId: nbDrive.id,
        learnerId: nbLearner.id,
        resumeFileId: "file-resume-reject",
        currentRound: 1,
        status: "shortlisted",
        decidedByStaffProfileId: null,
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-18T11:00:00Z",
      },
    );
    mockDb.jobMatches.unshift({
      id: "jm-nb-pending-test",
      tenantId: TENANT.northbridge,
      learnerId: nbLearner.id,
      driveId: nbDrive.id,
      aiGenerated: true,
      band: "possible",
      reasons: ["Matches degree programme."],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-12-18T09:00:00Z",
    });

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      const driveList = await screen.findByRole("list", { name: "Drives" }, T);

      // 1. Add recruiter.
      fireEvent.click(screen.getByRole("button", { name: "Add recruiter" }));
      const recDialog = await screen.findByRole("dialog", { name: "Add recruiter" }, T);
      fireEvent.change(within(recDialog).getByLabelText(/Organisation name/), {
        target: { value: "Solstice Robotics" },
      });
      fireEvent.change(within(recDialog).getByLabelText(/Sector/), {
        target: { value: "Robotics" },
      });
      fireEvent.change(within(recDialog).getByLabelText(/Contact name/), {
        target: { value: "Morgan Lee" },
      });
      fireEvent.change(within(recDialog).getByLabelText(/Contact email/), {
        target: { value: "hiring@solstice.example" },
      });
      fireEvent.click(within(recDialog).getByRole("button", { name: "Save recruiter" }));
      const recNotice = await screen.findByText("Recruiter added", {}, T);
      expect(recNotice.textContent).not.toContain("Solstice Robotics");
      expect(recNotice.textContent).not.toContain("Morgan Lee");

      // 2. Add drive and open it.
      fireEvent.click(screen.getByRole("button", { name: "Add drive" }));
      const driveDialog = await screen.findByRole("dialog", { name: "Add placement drive" }, T);
      fireEvent.change(within(driveDialog).getByLabelText(/Drive title/), {
        target: { value: "Autumn Robotics Drive" },
      });
      fireEvent.change(within(driveDialog).getByLabelText(/Roles/), {
        target: { value: "Robotics Engineer" },
      });
      fireEvent.change(within(driveDialog).getByLabelText(/Minimum annual CTC/), {
        target: { value: "5200000" },
      });
      fireEvent.click(within(driveDialog).getByRole("button", { name: "Save drive" }));
      const driveNotice = await screen.findByText("Drive added", {}, T);
      expect(driveNotice.textContent).not.toContain("5200000");

      const newDriveCard = (
        await within(driveList).findByText("Autumn Robotics Drive", {}, T)
      ).closest("li")!;
      fireEvent.click(within(newDriveCard).getByRole("button", { name: "Open drive" }));
      expect(await screen.findByText("Drive opened", {}, T)).toBeVisible();

      // Offline disables write buttons on Drives.
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Add recruiter" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add drive" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      setOnline(online, true);

      // 3. Applications: shortlist -> advance -> selected -> make offer; not_selected with confirm; revoke another offer.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      const appList = await screen.findByRole("list", { name: "Applications" }, T);
      const firstCard = (await within(appList).findAllByRole("listitem", {}, T))[0]!;
      fireEvent.click(within(firstCard).getByRole("button", { name: "Shortlist" }));
      expect(await screen.findByText("Application shortlisted", {}, T)).toBeVisible();

      fireEvent.click(
        await within(firstCard).findByRole("button", { name: "Advance to next round" }, T),
      );
      expect(await screen.findByText("Application advanced to next round", {}, T)).toBeVisible();

      fireEvent.click(await within(firstCard).findByRole("button", { name: "Selected" }, T));
      expect(await screen.findByText("Application marked as selected", {}, T)).toBeVisible();

      // Make offer on the newly selected application.
      fireEvent.click(await within(firstCard).findByRole("button", { name: "Make offer" }, T));
      const offerDialog = await screen.findByRole("dialog", { name: "Make placement offer" }, T);
      fireEvent.change(within(offerDialog).getByLabelText(/Role/), {
        target: { value: "Systems Engineer" },
      });
      fireEvent.change(within(offerDialog).getByLabelText(/Annual CTC/), {
        target: { value: "4800000" },
      });
      fireEvent.click(within(offerDialog).getByRole("button", { name: "Save offer" }));
      const offerNotice = await screen.findByText("Offer created", {}, T);
      expect(offerNotice.textContent).not.toContain("4800000");
      expect(offerNotice.textContent).not.toContain(learnerName);

      // Revoke the newly created offer.
      fireEvent.click(within(firstCard).getByRole("button", { name: "Show offers" }));
      fireEvent.click(await within(firstCard).findByRole("button", { name: "Revoke" }, T));
      const revokeDialog = await screen.findByRole("dialog", { name: "Revoke offer" }, T);
      fireEvent.click(within(revokeDialog).getByRole("button", { name: "Revoke" }));
      expect(await screen.findByText("Offer revoked", {}, T)).toBeVisible();

      // Not selected on the second seeded application requires confirmation stating a person decides.
      fireEvent.click(within(appList).getAllByRole("button", { name: "Not selected" })[0]!);
      const nsDialog = await screen.findByRole("dialog", { name: "Mark as not selected" }, T);
      expect(within(nsDialog).getByText(/A person decides/i)).toBeVisible();
      fireEvent.click(within(nsDialog).getByRole("button", { name: "Confirm not selected" }));
      const nsNotice = await screen.findByText("Application marked as not selected", {}, T);
      expect(nsNotice.textContent).not.toContain(learnerName);

      // 4. Guidance: add session and edit its notes.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
      await screen.findByRole("list", { name: "Guidance" }, T);
      fireEvent.click(screen.getByRole("button", { name: "Add session" }));
      const addGDialog = await screen.findByRole("dialog", { name: "Add guidance session" }, T);
      await waitFor(
        () =>
          expect(
            (within(addGDialog).getByLabelText(/Learner/) as HTMLSelectElement).options.length,
          ).toBeGreaterThan(0),
        T,
      );
      fireEvent.change(within(addGDialog).getByLabelText(/Topic/), {
        target: { value: "Portfolio review" },
      });
      fireEvent.change(within(addGDialog).getByLabelText(/Notes/), {
        target: { value: "Private guidance note alpha." },
      });
      fireEvent.click(within(addGDialog).getByRole("button", { name: "Save session" }));
      const addGNotice = await screen.findByText("Guidance session added", {}, T);
      expect(addGNotice.textContent).not.toContain("Private guidance note alpha.");
      expect(addGNotice.textContent).not.toContain(learnerName);

      const guidanceList = await screen.findByRole("list", { name: "Guidance" }, T);
      const addedCard = (await within(guidanceList).findByText("Portfolio review", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(addedCard).getByRole("button", { name: "Edit" }));
      const editGDialog = await screen.findByRole("dialog", { name: "Edit guidance session" }, T);
      fireEvent.change(within(editGDialog).getByLabelText(/Notes/), {
        target: { value: "Updated confidential note." },
      });
      fireEvent.click(within(editGDialog).getByRole("button", { name: "Save session" }));
      const editGNotice = await screen.findByText("Guidance session updated", {}, T);
      expect(editGNotice.textContent).not.toContain("Updated confidential note.");

      // 5. AI advice: dismiss pending job match; controls disappear afterwards.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
      const matchList = await screen.findByRole("list", { name: "Job matches" }, T);
      fireEvent.click(await within(matchList).findByRole("button", { name: "Dismiss" }, T));
      expect(await screen.findByText("Job match dismissed", {}, T)).toBeVisible();
      await waitFor(
        () =>
          expect(
            within(matchList).queryByRole("button", { name: "Dismiss" }),
          ).not.toBeInTheDocument(),
        T,
      );
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
