import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

function pdfFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, {
    type: "application/pdf",
  });
}

function exeFile(name: string) {
  return new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], name, {
    type: "application/x-msdownload",
  });
}

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function addOpenTrip(tenantId: string, id: string, title: string, learnerIds: readonly string[]) {
  const campus = mockDb.campuses.find((c) => c.tenantId === tenantId)!;
  const staff = mockDb.roleProfiles.find((r) => r.tenantId === tenantId && r.kind === "staff")!;
  mockDb.trips.push({
    id,
    tenantId,
    campusId: campus.id,
    title,
    leaderStaffProfileId: staff.id,
    staffStaffProfileIds: [],
    learnerIds: [...learnerIds],
    currentVersion: 1,
    status: "open_for_consent",
    createdAt: "2026-12-18T08:00:00Z",
    updatedAt: "2026-12-18T09:00:00Z",
  });
  mockDb.tripVersions.push({
    id: `tv-${id}-1`,
    tenantId,
    tripId: id,
    version: 1,
    departsAt: "2026-12-22T09:00:00Z",
    returnsAt: "2026-12-22T15:00:00Z",
    destination: "Botanical Gardens",
    itinerary: [{ at: "2026-12-22T10:00:00Z", place: "Glasshouse", activity: "Tour" }],
    overnight: false,
    costPerLearner: 0,
    currency: "GBP",
    changeSummary: null,
    createdAt: "2026-12-18T08:00:00Z",
  });
}

function findLinkedLearner(tenantId: string) {
  const rel = mockDb.guardianRelationships.find((r) => r.tenantId === tenantId)!;
  const learner = mockDb.learners.find(
    (l) => l.tenantId === tenantId && l.personId === rel.learnerPersonId,
  )!;
  const learnerPerson = mockDb.people.find((p) => p.id === learner.personId)!;
  const guardianPerson = mockDb.people.find((p) => p.id === rel.guardianPersonId)!;
  return {
    learner,
    guardianPersonId: rel.guardianPersonId,
    learnerName: learnerPerson.preferredName ?? learnerPerson.legalName,
    guardianName: guardianPerson.preferredName ?? guardianPerson.legalName,
  };
}

function assertCleanOutputs(consoleCalls: readonly unknown[][], forbidden: readonly string[]) {
  const regions = document.querySelectorAll('[role="status"], [role="alert"], [aria-live]');
  for (const region of regions) {
    const text = (region.textContent ?? "").toLowerCase();
    for (const secret of forbidden) {
      expect(text).not.toContain(secret.toLowerCase());
    }
  }
  const logged = consoleCalls
    .flat()
    .map((v) => String(v))
    .join(" ")
    .toLowerCase();
  for (const secret of forbidden) {
    expect(logged).not.toContain(secret.toLowerCase());
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  act(() => window.dispatchEvent(new Event("online")));
  resetMockDb();
});

describe("M66 paper-scan consent controls (D126 / D127)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("uploads a PDF scan, records paper consent, opens the scan once without DOM leak, rejects .exe and respects offline", async () => {
    const { learner, guardianPersonId, learnerName, guardianName } = findLinkedLearner(
      TENANT.riverside,
    );
    const tripId = "trip-rv-paper-test";
    addOpenTrip(TENANT.riverside, tripId, "Botanical visit", [learner.id]);

    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await screen.findByRole("list", { name: "Trips" }, T);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    const tripFilter = await screen.findByLabelText("Trip", {}, T);
    fireEvent.change(tripFilter, { target: { value: tripId } });

    fireEvent.click(await screen.findByRole("button", { name: "Record paper consent" }, T));
    const dialog = await screen.findByRole("dialog", { name: "Record paper consent" }, T);
    await waitFor(
      () =>
        expect((within(dialog).getByLabelText(/Guardian/) as HTMLSelectElement).value).toBe(
          guardianPersonId,
        ),
      T,
    );

    // Reject .exe with zero upload/consent requests.
    const countWriteCalls = () =>
      fetchSpy.mock.calls.filter(([input]) => {
        const url =
          typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
        return url.includes("/trip-consent-files") || url.includes("/trip-consents");
      }).length;
    const beforeExe = countWriteCalls();
    const fileInput = within(dialog).getByLabelText(/Signed form scan/);
    fireEvent.change(fileInput, { target: { files: [exeFile("bad-form.exe")] } });
    expect(
      await within(dialog).findByText("Only PDF, JPEG or PNG files are accepted", {}, T),
    ).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Record" }));
    expect(countWriteCalls()).toBe(beforeExe);

    // Upload valid PDF scan and record paper consent.
    const fileName = "signed-secret-consent-2026.pdf";
    fireEvent.change(fileInput, { target: { files: [pdfFile(fileName)] } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Medical note may be shared/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Record" }));

    expect(await screen.findByText("Paper consent recorded", {}, T)).toBeVisible();
    const recorded = mockDb.tripConsents.find(
      (c) =>
        c.tripId === tripId && c.learnerId === learner.id && c.signatureMethod === "paper_scan",
    );
    expect(recorded).toBeDefined();
    expect(recorded?.paperFileId).toBeTruthy();
    expect(recorded?.guardianPersonId).toBe(guardianPersonId);
    expect(recorded?.medicalNoteShared).toBe(true);

    // Exactly one upload initiation and one consent POST.
    const urls = fetchSpy.mock.calls.map(([input, init]) => {
      const url =
        typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      return `${method} ${url}`;
    });
    expect(
      urls.filter((u) => u.startsWith("POST ") && u.includes("/trip-consent-files/uploads")),
    ).toHaveLength(1);
    expect(urls.filter((u) => u.startsWith("POST ") && u.includes("/trip-consents"))).toHaveLength(
      1,
    );

    const consentList = await screen.findByRole("list", { name: "Consents" }, T);
    const row = (await within(consentList).findByText("Paper scan", {}, T)).closest("li")!;
    expect(row.textContent).not.toContain(recorded!.paperFileId!);
    expect(row.textContent).not.toContain(guardianPersonId);

    // Open scan calls window.open once with noopener,noreferrer and never puts the link in the DOM.
    fireEvent.click(within(row).getByRole("button", { name: "Open scan" }));
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
    const [openedUrl, target, features] = openSpy.mock.calls[0]!;
    expect(typeof openedUrl).toBe("string");
    expect(target).toBe("_blank");
    expect(features).toBe("noopener,noreferrer");
    expect(document.body.innerHTML).not.toContain(String(openedUrl));

    // Offline disables both controls and sends nothing.
    setOnline(onlineSpy, false);
    const recordBtn = await screen.findByRole("button", { name: "Record paper consent" }, T);
    const openBtn = within(row).getByRole("button", { name: "Open scan" });
    expect(recordBtn).toBeDisabled();
    expect(openBtn).toBeDisabled();
    expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
    const beforeOfflineClicks = fetchSpy.mock.calls.length;
    fireEvent.click(recordBtn);
    fireEvent.click(openBtn);
    expect(fetchSpy.mock.calls.length).toBe(beforeOfflineClicks);

    // Clean live regions and console logs (no file name, sha256, names or ids).
    assertCleanOutputs(
      [...logSpy.mock.calls, ...infoSpy.mock.calls, ...warnSpy.mock.calls],
      [
        fileName,
        learnerName,
        guardianName,
        learner.id,
        guardianPersonId,
        recorded!.paperFileId!,
        "sha256",
      ],
    );
  });

  it("retries a failed consent after upload without uploading a second time", async () => {
    const { learner, guardianPersonId } = findLinkedLearner(TENANT.riverside);
    const tripId = "trip-rv-paper-retry";
    addOpenTrip(TENANT.riverside, tripId, "Museum visit", [learner.id]);

    const realFetch = globalThis.fetch.bind(globalThis);
    let failConsentOnce = true;
    let uploadInitCount = 0;
    let consentPostCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      if (method === "POST" && url.includes("/trip-consent-files/uploads")) uploadInitCount += 1;
      if (method === "POST" && url.includes("/trip-consents")) {
        consentPostCount += 1;
        if (failConsentOnce) {
          failConsentOnce = false;
          return new Response(JSON.stringify({ code: "internal", message: "Temporary error" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      }
      return realFetch(input, init);
    });

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await screen.findByRole("list", { name: "Trips" }, T);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    fireEvent.change(await screen.findByLabelText("Trip", {}, T), { target: { value: tripId } });
    fireEvent.click(await screen.findByRole("button", { name: "Record paper consent" }, T));

    const dialog = await screen.findByRole("dialog", { name: "Record paper consent" }, T);
    await waitFor(
      () =>
        expect((within(dialog).getByLabelText(/Guardian/) as HTMLSelectElement).value).toBe(
          guardianPersonId,
        ),
      T,
    );
    fireEvent.change(within(dialog).getByLabelText(/Signed form scan/), {
      target: { files: [pdfFile("retry-scan.pdf")] },
    });

    // First attempt: upload succeeds, consent fails with 500.
    fireEvent.click(within(dialog).getByRole("button", { name: "Record" }));
    expect(await within(dialog).findByText("Could not save — try again", {}, T)).toBeVisible();
    expect(uploadInitCount).toBe(1);
    expect(consentPostCount).toBe(1);

    // Second attempt: reuses uploaded file id without a second upload.
    fireEvent.click(within(dialog).getByRole("button", { name: "Record" }));
    expect(await screen.findByText("Paper consent recorded", {}, T)).toBeVisible();
    expect(uploadInitCount).toBe(1);
    expect(consentPostCount).toBe(2);
  });

  it("hides paper consent and open scan controls from teacher, learner and guardian (guardian keeps Give consent)", async () => {
    const { learner, guardianPersonId } = findLinkedLearner(TENANT.riverside);
    const tripId = "trip-rv-paper-rbac";
    addOpenTrip(TENANT.riverside, tripId, "Observatory trip", [learner.id]);
    mockDb.tripConsents.push({
      id: "tc-rv-paper-rbac",
      tenantId: TENANT.riverside,
      tripId,
      tripVersion: 1,
      learnerId: learner.id,
      guardianPersonId,
      decision: "given",
      medicalNoteShared: false,
      at: "2026-12-18T10:00:00Z",
      signatureMethod: "paper_scan",
      paperFileId: "file-rv-paper-rbac",
    });

    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = [
      ...teacherRole.permissions.filter((p) => !p.startsWith("m66.")),
      "m66.trips.read",
    ];

    for (const role of ["teacher", "learner", "guardian"] as const) {
      const view = renderApp(route, { as: persona(TENANT.riverside, role), modules: MODULES });
      await screen.findByRole("list", { name: "Trips" }, T);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
      fireEvent.change(await screen.findByLabelText("Trip", {}, T), { target: { value: tripId } });
      await screen.findByRole("heading", { name: "Consents", level: 2 }, T);
      expect(
        screen.queryByRole("button", { name: "Record paper consent" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open scan" })).not.toBeInTheDocument();
      if (role === "guardian") {
        expect(await screen.findByRole("button", { name: "Give consent" }, T)).toBeVisible();
      }
      view.unmount();
    }
  });
});
