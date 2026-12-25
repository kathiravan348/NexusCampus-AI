import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/transport";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function postsTo(calls: readonly (readonly unknown[])[], path: string) {
  return calls.filter(([req, init]) => {
    const url = req instanceof Request ? req.url : String(req);
    const method = req instanceof Request ? req.method : (init as RequestInit | undefined)?.method;
    return url.includes(path) && method === "POST";
  });
}

function learnerNameForId(learnerId: string): string {
  const learner = mockDb.learners.find((l) => l.id === learnerId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

function setField(scope: HTMLElement, label: RegExp, value: string) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

function fillRoute(dialog: HTMLElement, code: string, name: string, s1: string, s2: string) {
  setField(dialog, /Route code/, code);
  setField(dialog, /Route name/, name);
  setField(dialog, /Stop name 1/, s1);
  setField(dialog, /Scheduled time 1/, "07:20");
  setField(dialog, /Stop name 2/, s2);
  setField(dialog, /Scheduled time 2/, "07:45");
}

async function openScanSaveBtn(card: HTMLElement) {
  const openBtn = await within(card).findByRole("button", { name: "Record boarding scan" }, T);
  await waitFor(() => expect(openBtn).toBeEnabled(), T);
  fireEvent.click(openBtn);
  const dialog = await screen.findByRole("dialog", { name: "Record boarding scan" }, T);
  const saveBtn = within(dialog).getByRole("button", { name: "Save scan" });
  await waitFor(() => expect(saveBtn).toBeEnabled(), T);
  return { dialog, saveBtn };
}

function nbFixtures() {
  const nbRoute = mockDb.transportRoutes.find(
    (r) => r.tenantId === TENANT.northbridge && r.active,
  )!;
  const nbVehicle = mockDb.vehicles.find((v) => v.tenantId === TENANT.northbridge && v.active)!;
  const nbStopAssign = mockDb.stopAssignments.find(
    (a) => a.tenantId === TENANT.northbridge && a.routeId === nbRoute.id,
  )!;
  return {
    nbRoute,
    nbVehicle,
    nbStopAssign,
    nbLearnerName: learnerNameForId(nbStopAssign.learnerId),
    nbStopName: nbRoute.stops.find((s) => s.id === nbStopAssign.stopId)!.name,
  };
}

function pushNbTrip(
  id: string,
  routeId: string,
  vehicleId: string,
  date: string,
  status: "scheduled" | "running",
) {
  mockDb.transportTrips.push({
    id,
    tenantId: TENANT.northbridge,
    routeId,
    vehicleId,
    date,
    status,
    startedAt: status === "running" ? `${date}T07:30:00Z` : null,
    endedAt: null,
    delayMinutes: null,
  });
}

afterEach(() => {
  resetMockDb();
});

describe("M52 writes (Transport)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M52")?.load();
  }, 20_000);

  it("opens the online schedule and requires a bus and driver", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Trips" }, T));
    fireEvent.click(await screen.findByRole("button", { name: "Schedule trips" }, T));
    const dialog = await screen.findByRole("dialog", { name: "Schedule trips" }, T);
    expect(within(dialog).getByRole("button", { name: "Schedule trips" })).toBeDisabled();
  }, 15000);

  it("lets a Northbridge admin add routes (409 on duplicate), add a vehicle and assign a driver, manage stop assignments, start a trip, send a delay alert, record a scan and accept a suggestion", async () => {
    const { nbRoute, nbVehicle, nbStopAssign, nbLearnerName, nbStopName } = nbFixtures();
    pushNbTrip(
      "trip-nb-scheduled-test",
      nbRoute.id,
      nbVehicle.id,
      nbStopAssign.validFrom,
      "scheduled",
    );
    mockDb.routeSuggestions.push({
      id: "rs-nb-pending-test",
      tenantId: TENANT.northbridge,
      routeId: nbRoute.id,
      kind: "delay_prediction",
      aiGenerated: true,
      summary: "Shift departure by 5 minutes during roadworks.",
      reasons: ["Consistent 5 minute delay over the last 7 school days."],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-12-17T08:00:00Z",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });

      // 1. Add route + duplicate code 409
      fireEvent.click(await screen.findByRole("button", { name: "Add route" }, T));
      const routeDialog = await screen.findByRole("dialog", { name: "Add transport route" }, T);
      fillRoute(routeDialog, "NB-WEST", "West loop", "Oak Gate", "Main Campus");
      fireEvent.click(within(routeDialog).getByRole("button", { name: "Save route" }));
      const routeAdded = await screen.findByText("Route added", {}, T);
      expect(routeAdded.textContent).not.toContain("Oak Gate");

      fireEvent.click(screen.getByRole("button", { name: "Add route" }));
      const dupDialog = await screen.findByRole("dialog", { name: "Add transport route" }, T);
      fillRoute(dupDialog, "NB-WEST", "Duplicate loop", "Stop A", "Stop B");
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Save route" }));
      expect(
        await within(dupDialog).findByText(
          "Code already in use or a removed stop is still assigned",
          {},
          T,
        ),
      ).toBeVisible();
      fireEvent.click(within(dupDialog).getByRole("button", { name: "Cancel" }));

      // 2. Add vehicle + assign driver (same person twice rejected client-side)
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Vehicles" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add vehicle" }, T));
      const vehDialog = await screen.findByRole("dialog", { name: "Add vehicle" }, T);
      setField(vehDialog, /Plate number/, "DEMO NB 99");
      setField(vehDialog, /Seats/, "30");
      fireEvent.click(within(vehDialog).getByRole("button", { name: "Save vehicle" }));
      expect(await screen.findByText("Vehicle added", {}, T)).toBeVisible();

      const vehCard = (await screen.findByText("DEMO NB 99", {}, T)).closest("li")!;
      fireEvent.click(within(vehCard).getByRole("button", { name: "Assign driver" }));
      const drvDialog = await screen.findByRole("dialog", { name: "Assign driver" }, T);
      const driverSelect = within(drvDialog).getByLabelText<HTMLSelectElement>(/^Driver/);
      await waitFor(() => expect(driverSelect.options.length).toBeGreaterThan(0), T);
      setField(drvDialog, /Attendant/, driverSelect.value);
      fetchSpy.mockClear();
      fireEvent.click(within(drvDialog).getByRole("button", { name: "Save assignment" }));
      const samePersonMsg = "Attendant cannot be the same person as the driver";
      expect(await within(drvDialog).findByText(samePersonMsg, {}, T)).toBeVisible();
      expect(postsTo(fetchSpy.mock.calls, "/driver-assignments")).toHaveLength(0);

      setField(drvDialog, /Attendant/, "");
      fireEvent.click(within(drvDialog).getByRole("button", { name: "Save assignment" }));
      expect(await screen.findByText("Driver assigned", {}, T)).toBeVisible();

      // 3. End stop assignment, then assign learner to stop (date validation)
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Assignments" }));
      const stopsList = await screen.findByRole("list", { name: "Stop assignments" }, T);
      const learnerCard = (await within(stopsList).findByText(nbLearnerName, {}, T)).closest("li")!;
      fireEvent.click(within(learnerCard).getByRole("button", { name: "End" }));
      const endDialog = await screen.findByRole("dialog", { name: "End stop assignment" }, T);
      fireEvent.click(within(endDialog).getByRole("button", { name: "End assignment" }));
      expect(await screen.findByText("Stop assignment ended", {}, T)).toBeVisible();

      fireEvent.click(screen.getByRole("button", { name: "Assign learner to stop" }));
      const stopDialog = await screen.findByRole("dialog", { name: "Assign learner to stop" }, T);
      const learnerSel = within(stopDialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSel.options.length).toBeGreaterThan(1), T);
      fireEvent.change(learnerSel, { target: { value: nbStopAssign.learnerId } });
      setField(stopDialog, /Valid from/, "2027-03-10");
      setField(stopDialog, /Valid to/, "2027-03-01");
      fetchSpy.mockClear();
      fireEvent.click(within(stopDialog).getByRole("button", { name: "Save assignment" }));
      const dateErr = "End date must be on or after the start date";
      expect(await within(stopDialog).findByText(dateErr, {}, T)).toBeVisible();
      expect(postsTo(fetchSpy.mock.calls, "/stop-assignments")).toHaveLength(0);

      setField(stopDialog, /Valid to/, "2027-03-31");
      fireEvent.click(within(stopDialog).getByRole("button", { name: "Save assignment" }));
      const stopAdded = await screen.findByText("Stop assignment added", {}, T);
      expect(stopAdded.textContent).not.toContain(nbLearnerName);
      expect(stopAdded.textContent).not.toContain(nbStopName);

      // 4. Start scheduled trip, send delay alert (guardian count only), record scan
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
      const startBtn = (await screen.findAllByRole("button", { name: "Start" }, T))[0]!;
      const tripCard = startBtn.closest("li")!;
      fireEvent.click(startBtn);
      expect(await screen.findByText("Trip started", {}, T)).toBeVisible();
      await waitFor(
        () =>
          expect(within(tripCard).queryByRole("button", { name: "Start" })).not.toBeInTheDocument(),
        T,
      );

      fireEvent.click(within(tripCard).getByRole("button", { name: "Send delay alert" }));
      const alertDialog = await screen.findByRole("dialog", { name: "Send delay alert" }, T);
      setField(alertDialog, /Delay minutes/, "15");
      setField(alertDialog, /Message/, "Roadworks near bridge");
      fireEvent.click(within(alertDialog).getByRole("button", { name: "Send alert" }));
      const alertNotice = await screen.findByText(/Alert sent to \d+ guardians/, {}, T);
      expect(alertNotice.textContent).not.toContain("Roadworks");
      expect(alertNotice.textContent).not.toContain(nbLearnerName);

      fireEvent.click(within(tripCard).getByRole("button", { name: "Show trip details" }));
      const { saveBtn } = await openScanSaveBtn(tripCard);
      fireEvent.click(saveBtn);
      const scanNotice = await screen.findByText("Scan recorded", {}, T);
      expect(scanNotice.textContent).not.toContain(nbLearnerName);
      expect(scanNotice.textContent).not.toContain(nbStopName);

      // 5. Accept pending suggestion
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Route suggestions" }));
      fireEvent.click(await screen.findByRole("button", { name: "Accept" }, T));
      expect(await screen.findByText("Suggestion accepted", {}, T)).toBeVisible();
      await waitFor(
        () => expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument(),
        T,
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("queues a boarding scan offline and sends exactly one POST when back online, while disabling L1 write buttons offline", async () => {
    const { nbRoute, nbVehicle, nbStopAssign, nbLearnerName, nbStopName } = nbFixtures();
    pushNbTrip(
      "trip-nb-running-offline",
      nbRoute.id,
      nbVehicle.id,
      nbStopAssign.validFrom,
      "running",
    );
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Trips" }, T));
      const tripList = await screen.findByRole("list", { name: "Trips" }, T);
      const runningCard = (await within(tripList).findByText("Running", {}, T)).closest("li")!;
      fireEvent.click(within(runningCard).getByRole("button", { name: "Show trip details" }));
      const { dialog: primeDialog } = await openScanSaveBtn(runningCard);
      fireEvent.click(within(primeDialog).getByRole("button", { name: "Cancel" }));
      const countScans = () =>
        mockDb.boardingScans.filter((s) => s.tenantId === TENANT.northbridge).length;
      const beforeOffline = countScans();
      fetchSpy.mockClear();
      setOnline(online, false);
      expect(within(runningCard).getByRole("button", { name: "Send delay alert" })).toBeDisabled();

      const { saveBtn: offSave } = await openScanSaveBtn(runningCard);
      fireEvent.click(offSave);
      const queued = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queued.textContent).not.toContain(nbLearnerName);
      expect(queued.textContent).not.toContain(nbStopName);
      expect(countScans()).toBe(beforeOffline);
      setOnline(online, true);
      await waitFor(() => expect(countScans()).toBe(beforeOffline + 1), T);
      expect(postsTo(fetchSpy.mock.calls, "/boarding-scans")).toHaveLength(1);
      setOnline(online, false);
      fireEvent.click(within(runningCard).getByRole("button", { name: "End" }));
      fireEvent.click(await screen.findByRole("button", { name: "End trip" }, T));
      expect(await within(runningCard).findByText("Completed", {}, T)).toBeVisible();
      const stored = () => mockDb.transportTrips.at(-1)!.status;
      expect(stored()).toBe("running");
      setOnline(online, true);
      await waitFor(() => expect(stored()).toBe("completed"), T);
      expect(postsTo(fetchSpy.mock.calls, "/status")).toHaveLength(1);

      setOnline(online, false);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Routes" }));
      expect(await screen.findByRole("button", { name: "Add route" }, T)).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
