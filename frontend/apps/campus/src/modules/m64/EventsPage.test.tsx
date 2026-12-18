import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/events";
const title = "Events & clubs";
const T = { timeout: 5000 } as const;

const M64_PATHS = [
  "/campus-events",
  "/clubs",
  "/club-memberships",
  "/event-registrations",
  "/houses",
  "/house-points",
  "/event-plan-drafts",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function seedRiversideExtras() {
  const rvConcert = mockDb.campusEvents.find(
    (e) => e.tenantId === TENANT.riverside && e.title === "Winter Alumni Concert",
  )!;
  mockDb.campusEvents.push({
    ...rvConcert,
    id: "01960000-0000-7000-8000-000000649901",
    title: "Spring Showcase Draft",
    status: "draft",
    startsAt: "2027-02-10T17:00:00Z",
    endsAt: "2027-02-10T19:00:00Z",
    ticketPrice: null,
    currency: null,
  });
  mockDb.eventRegistrations.push({
    id: "01960000-0000-7000-8000-000000649902",
    tenantId: TENANT.riverside,
    eventId: rvConcert.id,
    attendeeKind: "guest",
    attendeeRefId: null,
    guestName: "Robin Sample",
    status: "registered",
    ticketCount: 2,
    payment: "free",
    walletEntryId: null,
    providerReference: null,
    checkedInAt: null,
    clientId: null,
    createdAt: "2026-12-15T10:00:00Z",
    updatedAt: "2026-12-15T10:00:00Z",
  });
  const rvClub = mockDb.clubs.find((c) => c.tenantId === TENANT.riverside)!;
  mockDb.clubs.push({
    ...rvClub,
    id: "01960000-0000-7000-8000-000000649903",
    name: "Chess Club",
    category: "Games",
    active: false,
  });
}

afterEach(() => {
  resetMockDb();
});

describe("EventsPage (M64)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M64")?.load();
  }, 20_000);

  it("shows Events, Clubs, Houses and Plan drafts for Riverside admin with draft event, paid event guest registration, inactive club switch, house standings with correction, and AI drafts without decide controls", async () => {
    seedRiversideExtras();

    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Events", "Clubs", "Houses", "Plan drafts"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }
    expect(screen.queryByRole("tab", { name: "My registrations" })).not.toBeInTheDocument();

    // Events: draft event shows; paid event shows £8.50; guest name & providerReference hidden until opened.
    const eventList = await screen.findByRole("list", { name: "Events" }, T);
    expect(await within(eventList).findByText("Spring Showcase Draft", {}, T)).toBeVisible();
    expect(within(eventList).getByText("Draft")).toBeVisible();
    const concertCard = within(eventList).getByText("Winter Alumni Concert").closest("li")!;
    expect(within(concertCard).getByText("£8.50")).toBeVisible();
    expect(eventList).not.toHaveTextContent("Robin Sample");
    expect(eventList).not.toHaveTextContent("evt_pay_rv_01");

    fireEvent.click(within(concertCard).getByRole("button", { name: "Show details" }));
    const regList = await within(concertCard).findByRole("list", { name: "Registrations" }, T);
    expect(await within(regList).findByText("Guest: Robin Sample", {}, T)).toBeVisible();
    expect(within(regList).getByText("2 tickets")).toBeVisible();
    expect(regList).not.toHaveTextContent("evt_pay_rv_01");

    // Clubs: active club only by default; inactive club shows with switch on; opening loads members.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Clubs" }));
    const clubList = await screen.findByRole("list", { name: "Clubs" }, T);
    expect(await within(clubList).findByText("Track and Field Club", {}, T)).toBeVisible();
    expect(within(clubList).queryByText("Chess Club")).not.toBeInTheDocument();

    const trackCard = within(clubList).getByText("Track and Field Club").closest("li")!;
    fireEvent.click(within(trackCard).getByRole("button", { name: "Show members" }));
    const membersList = await within(trackCard).findByRole("list", { name: "Members" }, T);
    expect(await within(membersList).findByText("Captain", {}, T)).toBeVisible();

    fireEvent.click(screen.getByRole("switch", { name: "Include inactive" }));
    const chessHeading = await screen.findByText("Chess Club", {}, T);
    expect(chessHeading).toBeVisible();
    expect(within(chessHeading.closest("li")!).getByText("Inactive")).toBeVisible();

    // Houses: standings ordered by total (Cedar 10 before Willow 0) and correction shown as its own row.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Houses" }));
    const standingsList = await screen.findByRole("list", { name: "House standings" }, T);
    const standingItems = await within(standingsList).findAllByRole("listitem", {}, T);
    expect(standingItems[0]).toHaveTextContent("Cedar");
    expect(standingItems[0]).toHaveTextContent("10 points");
    expect(standingItems[1]).toHaveTextContent("Willow");
    expect(standingItems[1]).toHaveTextContent("0 points");

    const pointsList = await screen.findByRole("list", { name: "Latest house points" }, T);
    expect(within(pointsList).getByText("-10")).toBeVisible();
    expect(within(pointsList).getByText("Correction: duplicate entry")).toBeVisible();

    // Plan drafts: AI label, section and reasons, decision badge, NO write controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Plan drafts" }));
    const draftList = await screen.findByRole("list", { name: "Plan drafts" }, T);
    expect(await within(draftList).findByText("AI draft — a person decides", {}, T)).toBeVisible();
    expect(within(draftList).getByText("Winter Alumni Concert")).toBeVisible();
    expect(within(draftList).getByText("Schedule")).toBeVisible();
    expect(
      within(draftList).getByText("Past attendance totals support one seating in the hall."),
    ).toBeVisible();
    expect(within(draftList).getByText("Accepted")).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /accept|edit|reject|save|create|delete|register|award|check in/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows a Riverside learner no draft event, no registrations in an opened event, own registrations and memberships, and requests no /event-plan-drafts", async () => {
    seedRiversideExtras();
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
      for (const tab of ["Events", "Clubs", "My registrations", "Houses"]) {
        expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
      }
      expect(screen.queryByRole("tab", { name: "Plan drafts" })).not.toBeInTheDocument();

      const eventList = await screen.findByRole("list", { name: "Events" }, T);
      expect(await within(eventList).findByText("Winter Alumni Concert", {}, T)).toBeVisible();
      expect(within(eventList).queryByText("Spring Showcase Draft")).not.toBeInTheDocument();

      const concertCard = within(eventList).getByText("Winter Alumni Concert").closest("li")!;
      fireEvent.click(within(concertCard).getByRole("button", { name: "Show details" }));
      expect(within(concertCard).queryByText("Registrations")).not.toBeInTheDocument();
      expect(concertCard).not.toHaveTextContent("Robin Sample");
      expect(requested(fetch.mock.calls, "/event-registrations")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "My registrations" }));
      const myRegList = await screen.findByRole("list", { name: "My registrations" }, T);
      expect(await within(myRegList).findByText("House Relay Meet", {}, T)).toBeVisible();
      expect(within(myRegList).getByText("Attended")).toBeVisible();
      expect(myRegList).not.toHaveTextContent("Robin Sample");

      const myClubList = await screen.findByRole("list", { name: "Club memberships" }, T);
      expect(await within(myClubList).findByText("Track and Field Club", {}, T)).toBeVisible();
      expect(within(myClubList).getByText("Captain")).toBeVisible();

      expect(requested(fetch.mock.calls, "/event-plan-drafts")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("requests only /campus-events on open, and other M64 paths only after their tab or a row is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByText("Winter Alumni Concert", {}, T);
      expect(requested(fetch.mock.calls, "/campus-events")).toBe(true);
      expect(requested(fetch.mock.calls, "/clubs")).toBe(false);
      expect(requested(fetch.mock.calls, "/club-memberships")).toBe(false);
      expect(requested(fetch.mock.calls, "/event-registrations")).toBe(false);
      expect(requested(fetch.mock.calls, "/houses")).toBe(false);
      expect(requested(fetch.mock.calls, "/house-points")).toBe(false);
      expect(requested(fetch.mock.calls, "/event-plan-drafts")).toBe(false);

      const concertCard = screen.getByText("Winter Alumni Concert").closest("li")!;
      fireEvent.click(within(concertCard).getByRole("button", { name: "Show details" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/event-registrations")).toBe(true),
        T,
      );

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Clubs" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/clubs")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/club-memberships")).toBe(false);

      const trackCard = (await screen.findByText("Track and Field Club", {}, T)).closest("li")!;
      fireEvent.click(within(trackCard).getByRole("button", { name: "Show members" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/club-memberships")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Houses" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/houses")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/house-points")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/event-plan-drafts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Plan drafts" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/event-plan-drafts")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a role without m64.events.read no menu entry, No access on the route and requests no M64 path", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => !p.startsWith("m64."));
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M64_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
