import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/placement";
const T = { timeout: 5000 } as const;
type CallSpy = { readonly mock: { readonly calls: readonly (readonly unknown[])[] } };

const pdfFile = (name: string) =>
  new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, {
    type: "application/pdf",
  });
const pngFile = (name: string) =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: "image/png" });

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function countRequests(spy: CallSpy, method: string, fragment: string): number {
  return spy.mock.calls.filter(([input, init]) => {
    const req = input instanceof Request ? input : null;
    const url = req ? req.url : String(input);
    const reqMethod = (
      req ? req.method : ((init as RequestInit | undefined)?.method ?? "GET")
    ).toUpperCase();
    return reqMethod === method.toUpperCase() && url.includes(fragment);
  }).length;
}

function spyConsole() {
  return (["log", "info", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
}

function assertCleanOutput(consoleSpies: readonly CallSpy[], secrets: readonly string[]) {
  const live = [...document.querySelectorAll('[role="status"], [role="alert"]')]
    .map((el) => el.textContent ?? "")
    .join(" ");
  const logs = consoleSpies.flatMap((s) => s.mock.calls.flat().map(String)).join(" ");
  for (const secret of secrets) {
    expect(live).not.toContain(secret);
    expect(logs).not.toContain(secret);
    expect(document.title).not.toContain(secret);
  }
}

function seedOpenDrive(id: string, title: string) {
  const base = mockDb.placementDrives.find((d) => d.tenantId === TENANT.northbridge)!;
  mockDb.placementDrives.unshift({
    ...base,
    id,
    title,
    status: "open",
    opensAt: "2026-01-01T00:00:00Z",
    closesAt: "2027-12-31T23:59:59Z",
  });
}

function seedSelectedApp(id: string, driveId: string, learnerId: string, resumeFileId: string) {
  mockDb.placementApplications.unshift({
    id,
    tenantId: TENANT.northbridge,
    driveId,
    learnerId,
    resumeFileId,
    currentRound: 2,
    status: "selected",
    decidedByStaffProfileId: null,
    createdAt: "2026-12-17T08:00:00Z",
    updatedAt: "2026-12-18T12:00:00Z",
  });
}

afterEach(() => {
  resetMockDb();
});

describe("M67 résumé and offer letter controls", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M67")?.load();
  }, 20_000);

  it("lets a learner reject a PNG, upload a PDF résumé once across an apply retry, apply, and open own résumé", async () => {
    seedOpenDrive("drive-nb-open-apply", "Spring Cloud Drive");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const consoleSpies = spyConsole();
    server.use(
      http.post(
        "*/placement-applications",
        () =>
          HttpResponse.json(
            { error: { code: "internal", message: "Temporary failure" } },
            { status: 500 },
          ),
        { once: true },
      ),
    );

    try {
      const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
      const nbPerson = mockDb.people.find((p) => p.id === nbLearner.personId)!;
      const learnerName = nbPerson.preferredName ?? nbPerson.legalName;

      const view = renderApp(route, {
        as: persona(TENANT.northbridge, "learner"),
        modules: MODULES,
      });
      const driveList = await screen.findByRole("list", { name: "Drives" }, T);
      const openCard = (await within(driveList).findByText("Spring Cloud Drive", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(await within(openCard).findByRole("button", { name: "Apply" }, T));

      const dialog = await screen.findByRole("dialog", { name: "Apply to drive" }, T);
      const input = within(dialog).getByLabelText(/Résumé \(PDF\)/);

      // PNG rejected with field error and zero upload/apply requests.
      fireEvent.change(input, { target: { files: [pngFile("not-a-pdf.png")] } });
      expect(await within(dialog).findByText("Choose a PDF file", {}, T)).toBeVisible();
      expect(countRequests(fetchSpy, "POST", "/placement-files/uploads")).toBe(0);
      expect(countRequests(fetchSpy, "POST", "/placement-applications")).toBe(0);

      // Valid PDF: first apply fails after upload, retry reuses file id with no second upload.
      fireEvent.change(input, { target: { files: [pdfFile("secret-learner-resume.pdf")] } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
      expect(await within(dialog).findByText("Could not save — try again", {}, T)).toBeVisible();
      expect(countRequests(fetchSpy, "POST", "/placement-files/uploads")).toBe(1);
      expect(countRequests(fetchSpy, "POST", "/placement-applications")).toBe(1);

      fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
      expect(await screen.findByText("Application sent", {}, T)).toBeVisible();
      expect(countRequests(fetchSpy, "POST", "/placement-files/uploads")).toBe(1);
      expect(countRequests(fetchSpy, "POST", "/placement-applications")).toBe(2);
      await waitFor(
        () =>
          expect(within(openCard).queryByRole("button", { name: "Apply" })).not.toBeInTheDocument(),
        T,
      );

      // Open the newly uploaded résumé on Applications tab.
      const createdApp = mockDb.placementApplications.find(
        (a) => a.driveId === "drive-nb-open-apply",
      )!;
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      const appList = await screen.findByRole("list", { name: "Applications" }, T);
      const appCard = (await within(appList).findByText("Spring Cloud Drive", {}, T)).closest(
        "li",
      )!;
      expect(document.body.textContent).not.toContain(createdApp.resumeFileId);

      fireEvent.click(within(appCard).getByRole("button", { name: "Open résumé" }));
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
      const [openedUrl, target, features] = openSpy.mock.calls[0]!;
      expect(target).toBe("_blank");
      expect(features).toBe("noopener,noreferrer");
      expect(document.body.innerHTML).not.toContain(String(openedUrl));

      // Offline disables file controls and sends nothing.
      const beforeOffline = countRequests(fetchSpy, "GET", "/placement-files/");
      setOnline(online, false);
      expect(within(appCard).getByRole("button", { name: "Open résumé" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      fireEvent.click(within(appCard).getByRole("button", { name: "Open résumé" }));
      expect(countRequests(fetchSpy, "GET", "/placement-files/")).toBe(beforeOffline);
      setOnline(online, true);

      assertCleanOutput(consoleSpies, [
        "secret-learner-resume.pdf",
        "not-a-pdf.png",
        createdApp.resumeFileId,
        learnerName,
      ]);
      view.unmount();
    } finally {
      online.mockRestore();
      fetchSpy.mockRestore();
      openSpy.mockRestore();
      for (const s of consoleSpies) s.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a Northbridge admin send offers with and without an offer letter, open files, and shows no Apply button", async () => {
    seedOpenDrive("drive-nb-offer-test", "Platform Engineering Drive");
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    seedSelectedApp(
      "app-nb-sel-no-letter",
      "drive-nb-offer-test",
      nbLearner.id,
      "file-resume-sel-2",
    );
    seedSelectedApp(
      "app-nb-sel-with-letter",
      "drive-nb-offer-test",
      nbLearner.id,
      "file-resume-sel-1",
    );

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const consoleSpies = spyConsole();

    try {
      const view = renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByRole("list", { name: "Drives" }, T);
      expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      const appList = await screen.findByRole("list", { name: "Applications" }, T);
      const cards = await within(appList).findAllByRole("listitem", {}, T);

      // Offer 1: with PDF offer letter.
      fireEvent.click(within(cards[0]!).getByRole("button", { name: "Make offer" }));
      const dialog1 = await screen.findByRole("dialog", { name: "Make placement offer" }, T);
      fireEvent.change(within(dialog1).getByLabelText(/Role/), { target: { value: "Staff SWE" } });
      fireEvent.change(within(dialog1).getByLabelText(/Annual CTC/), {
        target: { value: "6100000" },
      });
      fireEvent.change(within(dialog1).getByLabelText(/Offer letter \(PDF\)/), {
        target: { files: [pdfFile("confidential-offer-letter.pdf")] },
      });
      fireEvent.click(within(dialog1).getByRole("button", { name: "Save offer" }));
      expect(await screen.findByText("Offer created", {}, T)).toBeVisible();
      expect(countRequests(fetchSpy, "POST", "/placement-files/uploads")).toBe(1);

      const offerWithLetter = mockDb.placementOffers.find(
        (o) => o.applicationId === "app-nb-sel-with-letter",
      )!;
      expect(offerWithLetter.offerLetterFileId).not.toBeNull();
      fireEvent.click(within(cards[0]!).getByRole("button", { name: "Show offers" }));
      const offerList1 = await within(cards[0]!).findByRole("list", { name: "Offers" }, T);
      expect(document.body.textContent).not.toContain(offerWithLetter.offerLetterFileId!);
      fireEvent.click(
        await within(offerList1).findByRole("button", { name: "Open offer letter" }, T),
      );
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
      const [openedUrl, target, features] = openSpy.mock.calls[0]!;
      expect(target).toBe("_blank");
      expect(features).toBe("noopener,noreferrer");
      expect(document.body.innerHTML).not.toContain(String(openedUrl));

      // Offer 2: without offer letter -> offerLetterFileId: null, no new upload.
      fireEvent.click(within(cards[1]!).getByRole("button", { name: "Make offer" }));
      const dialog2 = await screen.findByRole("dialog", { name: "Make placement offer" }, T);
      fireEvent.change(within(dialog2).getByLabelText(/Role/), {
        target: { value: "Data Analyst" },
      });
      fireEvent.change(within(dialog2).getByLabelText(/Annual CTC/), {
        target: { value: "4200000" },
      });
      fireEvent.click(within(dialog2).getByRole("button", { name: "Save offer" }));
      await waitFor(
        () =>
          expect(
            screen.queryByRole("dialog", { name: "Make placement offer" }),
          ).not.toBeInTheDocument(),
        T,
      );
      expect(countRequests(fetchSpy, "POST", "/placement-files/uploads")).toBe(1);
      expect(
        mockDb.placementOffers.find((o) => o.applicationId === "app-nb-sel-no-letter")!
          .offerLetterFileId,
      ).toBeNull();
      assertCleanOutput(consoleSpies, [
        "confidential-offer-letter.pdf",
        "6100000",
        offerWithLetter.offerLetterFileId!,
      ]);
      view.unmount();

      // Learner opens their own offer letter; expired 403 shows fixed message.
      const learnerView = renderApp(route, {
        as: persona(TENANT.northbridge, "learner"),
        modules: MODULES,
      });
      await screen.findByRole("list", { name: "Drives" }, T);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      const learnerApps = await screen.findByRole("list", { name: "Applications" }, T);
      const learnerCard = (
        await within(learnerApps).findAllByText("Platform Engineering Drive", {}, T)
      )[0]!.closest("li")!;
      fireEvent.click(within(learnerCard).getByRole("button", { name: "Show offers" }));
      const openLetterBtn = await within(learnerCard).findByRole(
        "button",
        { name: "Open offer letter" },
        T,
      );
      fireEvent.click(openLetterBtn);
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(2), T);
      server.use(
        http.get("*/placement-files/:id/file", () =>
          HttpResponse.json({ error: { code: "forbidden", message: "Expired" } }, { status: 403 }),
        ),
      );
      fireEvent.click(openLetterBtn);
      expect(await screen.findByText("Link expired — try again", {}, T)).toBeVisible();
      learnerView.unmount();
    } finally {
      online.mockRestore();
      fetchSpy.mockRestore();
      openSpy.mockRestore();
      for (const s of consoleSpies) s.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("hides Apply and file-open controls from a teacher (read-only) and denies a guardian", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = [
      ...teacherRole.permissions.filter((p) => !p.startsWith("m67.")),
      "m67.placement.read",
    ];
    const teacherView = renderApp(route, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });
    await screen.findByRole("list", { name: "Drives" }, T);
    expect(
      screen.queryByRole("button", { name: /apply|open résumé|open offer letter/i }),
    ).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
    await screen.findByRole("heading", { name: "Applications", level: 2 }, T);
    expect(
      screen.queryByRole("button", { name: /apply|open résumé|open offer letter/i }),
    ).not.toBeInTheDocument();
    teacherView.unmount();

    const guardianView = renderApp(route, {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
    });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /apply|open résumé|open offer letter/i }),
    ).not.toBeInTheDocument();
    guardianView.unmount();
  });
});
