import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/transport";
const title = "Transport";
const T = { timeout: 5000 } as const;

const M52_PATHS = [
  "/transport-routes",
  "/vehicles",
  "/transport-trips",
  "/positions",
  "/stop-assignments",
  "/boarding-scans",
  "/delay-alerts",
  "/driver-assignments",
  "/route-suggestions",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function learnerNameForId(learnerId: string): string {
  const learner = mockDb.learners.find((l) => l.id === learnerId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

afterEach(() => {
  resetMockDb();
});

describe("TransportPage (M52)", () => {
  // Load the lazy screen once up front: under the full run its cold import alone can use up the first wait.
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M52")?.load();
  }, 20_000);

  it("shows five tabs for Riverside admin, inactive route with switch on, delayed trip detail without coordinates, and AI suggestions without decide controls", async () => {
    // Mark Riverside's afternoon route inactive to verify the manager "Include inactive" switch.
    const rvPm = mockDb.transportRoutes.find(
      (r) => r.tenantId === TENANT.riverside && r.code === "RV-PM",
    )!;
    rvPm.active = false;
    // Add a later scan for the same learner on Riverside's trip to verify Latest/Earlier badges.
    const rvScan = mockDb.boardingScans.find((s) => s.tenantId === TENANT.riverside)!;
    mockDb.boardingScans.push({
      ...rvScan,
      id: "bs-rv-alighted",
      event: "alighted",
      method: "manual",
      at: "2026-12-18T08:05:00Z",
      clientId: "52bc0099-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    });

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Routes", "Trips", "Vehicles", "Assignments", "Route suggestions"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }
    expect(screen.queryByRole("tab", { name: "My children's stops" })).not.toBeInTheDocument();

    // Routes tab: active routes only by default; stops appear in order with no raw coordinates.
    const routeList = await screen.findByRole("list", { name: "Routes" }, T);
    expect(
      await within(routeList).findByText("RV-AM — Morning campus shuttle", {}, T),
    ).toBeVisible();
    expect(
      within(routeList).queryByText("RV-PM — Afternoon campus shuttle"),
    ).not.toBeInTheDocument();

    const amCard = within(routeList).getByText("RV-AM — Morning campus shuttle").closest("li")!;
    fireEvent.click(within(amCard).getByRole("button", { name: "Show stops" }));
    const stopsList = await within(amCard).findByRole("list", { name: "Stops" }, T);
    expect(within(stopsList).getByText("Hill Park stop")).toBeVisible();
    expect(within(stopsList).getByText("07:25")).toBeVisible();
    expect(stopsList).not.toHaveTextContent("53.833");
    expect(stopsList).not.toHaveTextContent("-1.589");

    // Toggle "Include inactive" switch on: inactive route appears with Inactive badge.
    fireEvent.click(screen.getByRole("switch", { name: "Include inactive" }));
    const pmHeading = await screen.findByText("RV-PM — Afternoon campus shuttle", {}, T);
    expect(pmHeading).toBeVisible();
    expect(within(pmHeading.closest("li")!).getByText("Inactive")).toBeVisible();

    // Trips tab: delayed trip shows "Delayed by 12 min"; detail lists near-stop positions, scans and alert.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    expect(await within(tripList).findByText("Delayed by 12 min", {}, T)).toBeVisible();
    expect(within(tripList).getByText("DEMO RV 01")).toBeVisible();
    fireEvent.click(within(tripList).getByRole("button", { name: "Show trip details" }));

    const positionsList = await within(tripList).findByRole(
      "list",
      { name: "Vehicle positions" },
      T,
    );
    expect(within(positionsList).getByText("Near Hill Park stop")).toBeVisible();
    expect(positionsList).not.toHaveTextContent("53.833");
    expect(positionsList).not.toHaveTextContent("-1.589");

    const scansList = await within(tripList).findByRole("list", { name: "Boarding scans" }, T);
    expect(
      await within(scansList).findAllByText(learnerNameForId(rvScan.learnerId), {}, T),
    ).toHaveLength(2);
    expect(within(scansList).getByText("Latest")).toBeVisible();
    expect(within(scansList).getByText("Earlier")).toBeVisible();
    expect(within(scansList).getByText("Boarded")).toBeVisible();
    expect(within(scansList).getByText("Alighted")).toBeVisible();
    expect(scansList).not.toHaveTextContent(rvScan.learnerId);

    const alertsList = await within(tripList).findByRole("list", { name: "Delay alerts" }, T);
    expect(
      within(alertsList).getByText(
        "The morning campus shuttle is running 12 minutes late due to traffic.",
      ),
    ).toBeVisible();

    // Vehicles tab: plates in order, No tracker badge on vehicle without tracker.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Vehicles" }));
    const vehicleList = await screen.findByRole("list", { name: "Vehicles" }, T);
    expect(await within(vehicleList).findByText("DEMO RV 01", {}, T)).toBeVisible();
    expect(within(vehicleList).getByText("DEMO RV 02")).toBeVisible();
    expect(within(vehicleList).getByText("No tracker")).toBeVisible();

    // Assignments tab: driver assignments and stop assignments, no raw ids.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Assignments" }));
    const driversList = await screen.findByRole("list", { name: "Driver assignments" }, T);
    expect(await within(driversList).findByText("DEMO RV 01", {}, T)).toBeVisible();
    const stopsAssignList = await screen.findByRole("list", { name: "Stop assignments" }, T);
    expect(within(stopsAssignList).getAllByRole("listitem").length).toBeGreaterThan(0);

    // Route suggestions tab: AI label, summary, reasons, decision badge, NO decide controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Route suggestions" }));
    const suggestionList = await screen.findByRole("list", { name: "Route suggestions" }, T);
    expect(
      await within(suggestionList).findByText("AI suggestion — a person decides", {}, T),
    ).toBeVisible();
    expect(
      within(suggestionList).getByText(
        "Allow an extra 12 minutes for the morning shuttle in the arrival timetable.",
      ),
    ).toBeVisible();
    expect(within(suggestionList).getByText("Accepted")).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /accept|edit|reject|save|create|delete|send|start|end|record/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("names the stop of the learner's own route when two routes use the same stop id, and filters by route", async () => {
    const [first, second] = mockDb.transportRoutes.filter((r) => r.tenantId === TENANT.riverside);
    const row = mockDb.stopAssignments.find((r) => r.routeId === first!.id)!;
    const stop = first!.stops.find((s) => s.id === row.stopId)!;
    second!.stops[0] = { ...second!.stops[0]!, id: stop.id, name: "Far away stop" };

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Assignments" }, T));
    const list = await screen.findByRole("list", { name: "Stop assignments" }, T);
    expect((await within(list).findAllByText(new RegExp(stop.name), {}, T))[0]).toBeVisible();
    expect(within(list).queryByText(/Far away stop/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Route"), { target: { value: second!.id } });
    await waitFor(
      () => expect(screen.queryByRole("list", { name: "Stop assignments" })).toBeNull(),
      T,
    );
  });

  it("shows Routes, Trips, Vehicles and My children's stops for a Riverside guardian with own children only, and requests no driver-assignments or route-suggestions", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      for (const tab of ["Routes", "Trips", "My children's stops", "Vehicles"]) {
        expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
      }
      expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("My children's stops");
      expect(screen.queryByRole("tab", { name: "Assignments" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Route suggestions" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "My children's stops" }));
      const myStops = await screen.findByRole("list", { name: "My children's stops" }, T);
      // Riverside guardian is linked to Oliver and Mia (2 of 3 learners), not Leo.
      expect(within(myStops).getAllByRole("listitem")).toHaveLength(2);
      expect(myStops).not.toHaveTextContent("North Parade stop");

      expect(requested(fetch.mock.calls, "/driver-assignments")).toBe(false);
      expect(requested(fetch.mock.calls, "/route-suggestions")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows no child data for a teacher", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Routes" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Assignments" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Route suggestions" })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "My children's stops" }));
    expect(await screen.findByText("Nothing here yet", {}, T)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    fireEvent.click(await within(tripList).findByRole("button", { name: "Show trip details" }, T));
    expect(await within(tripList).findByText("No boarding scans recorded", {}, T)).toBeVisible();
    expect(within(tripList).getByText("No positions recorded")).toBeVisible();
  });

  it("requests only /transport-routes on open, and other paths only after their tab or a trip is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByText("RV-AM — Morning campus shuttle", {}, T);
      expect(requested(fetch.mock.calls, "/transport-routes")).toBe(true);
      expect(requested(fetch.mock.calls, "/vehicles")).toBe(false);
      expect(requested(fetch.mock.calls, "/transport-trips")).toBe(false);
      expect(requested(fetch.mock.calls, "/positions")).toBe(false);
      expect(requested(fetch.mock.calls, "/stop-assignments")).toBe(false);
      expect(requested(fetch.mock.calls, "/boarding-scans")).toBe(false);
      expect(requested(fetch.mock.calls, "/delay-alerts")).toBe(false);
      expect(requested(fetch.mock.calls, "/driver-assignments")).toBe(false);
      expect(requested(fetch.mock.calls, "/route-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/transport-trips")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/positions")).toBe(false);
      expect(requested(fetch.mock.calls, "/boarding-scans")).toBe(false);
      expect(requested(fetch.mock.calls, "/delay-alerts")).toBe(false);

      fireEvent.click(await screen.findByRole("button", { name: "Show trip details" }, T));
      await waitFor(() => expect(requested(fetch.mock.calls, "/positions")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/boarding-scans")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/delay-alerts")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/driver-assignments")).toBe(false);
      expect(requested(fetch.mock.calls, "/route-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Assignments" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/driver-assignments")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/stop-assignments")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/route-suggestions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Route suggestions" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/route-suggestions")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a role without m52.transport.read no menu entry, No access on the route and requests no M52 path", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => p !== "m52.transport.read");
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M52_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
