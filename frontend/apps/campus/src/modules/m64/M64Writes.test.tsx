import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/events";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M64 writes (Events & clubs)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M64")?.load();
  }, 20_000);

  it("lets a Northbridge admin add and publish an event, add a club and member with 409 handling and leave, and decide a pending plan draft", async () => {
    const nbPending = mockDb.eventPlanDrafts.filter(
      (d) => d.tenantId === TENANT.northbridge && d.decision === "pending",
    );
    if (nbPending.length === 0) {
      const nbEvent = mockDb.campusEvents.find((e) => e.tenantId === TENANT.northbridge)!;
      mockDb.eventPlanDrafts.push({
        id: "01960000-0000-7000-8000-000000649801",
        tenantId: TENANT.northbridge,
        eventId: nbEvent.id,
        aiGenerated: true,
        sections: [{ title: "Schedule", body: "Doors open at 17:00." }],
        reasons: ["Based on last term's attendance."],
        decision: "pending",
        decidedByStaffProfileId: null,
        decidedAt: null,
        createdAt: "2026-12-16T08:00:00Z",
      });
    }

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const eventList = await screen.findByRole("list", { name: "Events" }, T);

    // Add event
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    const evDialog = await screen.findByRole("dialog", { name: "Add event" }, T);
    fireEvent.change(within(evDialog).getByLabelText(/Event title/), {
      target: { value: "Science Expo" },
    });
    fireEvent.change(within(evDialog).getByLabelText(/Venue/), {
      target: { value: "Main Hall" },
    });
    fireEvent.click(within(evDialog).getByRole("button", { name: "Save event" }));
    const evToast = await screen.findByText("Event added", {}, T);
    expect(evToast.textContent).not.toContain("Science Expo");

    const expoCard = (await within(eventList).findByText("Science Expo", {}, T)).closest("li")!;
    fireEvent.click(within(expoCard).getByRole("button", { name: "Publish" }));
    const pubDialog = await screen.findByRole("dialog", { name: "Publish event" }, T);
    fireEvent.click(within(pubDialog).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Event published", {}, T)).toBeVisible();
    await waitFor(
      () =>
        expect(within(expoCard).queryByRole("button", { name: "Publish" })).not.toBeInTheDocument(),
      T,
    );

    // Clubs: add club, add member, duplicate add shows 409, member leaves
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Clubs" }));
    const clubList = await screen.findByRole("list", { name: "Clubs" }, T);
    fireEvent.click(screen.getByRole("button", { name: "Add club" }));
    const clubDialog = await screen.findByRole("dialog", { name: "Add club" }, T);
    fireEvent.change(within(clubDialog).getByLabelText(/Club name/), {
      target: { value: "Robotics Society" },
    });
    fireEvent.change(within(clubDialog).getByLabelText(/Category/), {
      target: { value: "STEM" },
    });
    fireEvent.click(within(clubDialog).getByRole("button", { name: "Save club" }));
    const clubToast = await screen.findByText("Club added", {}, T);
    expect(clubToast.textContent).not.toContain("Robotics Society");

    const roboCard = (await within(clubList).findByText("Robotics Society", {}, T)).closest("li")!;
    fireEvent.click(within(roboCard).getByRole("button", { name: "Show members" }));
    fireEvent.click(await within(roboCard).findByRole("button", { name: "Add member" }, T));
    const memDialog = await screen.findByRole("dialog", { name: "Add member" }, T);
    await waitFor(
      () => expect(within(memDialog).getByRole("button", { name: "Add member" })).toBeEnabled(),
      T,
    );
    fireEvent.click(within(memDialog).getByRole("button", { name: "Add member" }));
    expect(await screen.findByText("Member added", {}, T)).toBeVisible();

    // Second add of same learner -> 409 message
    fireEvent.click(within(roboCard).getByRole("button", { name: "Add member" }));
    const dupDialog = await screen.findByRole("dialog", { name: "Add member" }, T);
    fireEvent.click(within(dupDialog).getByRole("button", { name: "Add member" }));
    expect(
      await within(dupDialog).findByText("Already a member or the club is full", {}, T),
    ).toBeVisible();
    fireEvent.click(within(dupDialog).getByRole("button", { name: "Cancel" }));

    // Member leaves
    const leaveBtn = await within(roboCard).findByRole("button", { name: "Leave" }, T);
    fireEvent.click(leaveBtn);
    const leaveDialog = await screen.findByRole("dialog", { name: "End membership" }, T);
    fireEvent.click(within(leaveDialog).getByRole("button", { name: "Mark left" }));
    expect(await screen.findByText("Membership ended", {}, T)).toBeVisible();

    // Plan drafts: decide pending draft; decided draft shows no controls
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Plan drafts" }));
    const draftList = await screen.findByRole("list", { name: "Plan drafts" }, T);
    const acceptBtn = await within(draftList).findByRole("button", { name: "Accept" }, T);
    fireEvent.click(acceptBtn);
    expect(
      await screen.findByText("Plan draft accepted — nothing was created automatically", {}, T),
    ).toBeVisible();
    await waitFor(
      () =>
        expect(within(draftList).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument(),
      T,
    );
  });

  it("lets a Northbridge guardian register for free, wallet, online and full waitlist events, cancel with wallet refund note, and hides provider reference", async () => {
    const nbEvent = mockDb.campusEvents.find((e) => e.tenantId === TENANT.northbridge)!;
    const base = {
      ...nbEvent,
      status: "published" as const,
      audiences: ["learners" as const, "guardians" as const],
      startsAt: "2027-03-10T10:00:00Z",
      endsAt: "2027-03-10T12:00:00Z",
    };
    const freeId = "01960000-0000-7000-8000-000000649811";
    const paidId = "01960000-0000-7000-8000-000000649812";
    const fullId = "01960000-0000-7000-8000-000000649813";
    const onlineId = "01960000-0000-7000-8000-000000649814";
    mockDb.campusEvents.push(
      {
        ...base,
        id: freeId,
        title: "Open Chess Afternoon",
        capacity: 30,
        ticketPrice: null,
        currency: null,
      },
      {
        ...base,
        id: paidId,
        title: "Drama Night",
        capacity: 30,
        ticketPrice: 500,
        currency: "USD",
      },
      {
        ...base,
        id: fullId,
        title: "Full Workshop",
        capacity: 1,
        ticketPrice: null,
        currency: null,
      },
      {
        ...base,
        id: onlineId,
        title: "Gala Recital",
        capacity: 30,
        ticketPrice: 500,
        currency: "USD",
      },
    );
    mockDb.eventRegistrations.push({
      id: "01960000-0000-7000-8000-000000649815",
      tenantId: TENANT.northbridge,
      eventId: fullId,
      attendeeKind: "guest",
      attendeeRefId: null,
      guestName: "Early Guest",
      status: "registered",
      ticketCount: 1,
      payment: "free",
      walletEntryId: null,
      providerReference: null,
      checkedInAt: null,
      clientId: null,
      createdAt: "2026-12-15T10:00:00Z",
      updatedAt: "2026-12-15T10:00:00Z",
    });

    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "My registrations" }, T));
    const regBtn = await screen.findByRole("button", { name: "Register" }, T);

    // 1. Free event (guardian registers their child)
    fireEvent.click(regBtn);
    const d1 = await screen.findByRole("dialog", { name: "Register for event" }, T);
    await within(d1).findByRole("option", { name: "Open Chess Afternoon" }, T);
    await waitFor(
      () =>
        expect(
          (within(d1).getByLabelText(/Attendee/) as HTMLSelectElement).value.startsWith("learner:"),
        ).toBe(true),
      T,
    );
    fireEvent.change(within(d1).getByLabelText(/Event/), { target: { value: freeId } });
    fireEvent.click(within(d1).getByRole("button", { name: "Confirm registration" }));
    expect(await screen.findByText("Registered", { selector: "[role='status']" }, T)).toBeVisible();

    // 2. Paid event from wallet, then cancel (refund note shows)
    fireEvent.click(regBtn);
    const d2 = await screen.findByRole("dialog", { name: "Register for event" }, T);
    fireEvent.change(within(d2).getByLabelText(/Event/), { target: { value: paidId } });
    fireEvent.click(within(d2).getByRole("button", { name: "Confirm registration" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
    const regList = await screen.findByRole("list", { name: "My registrations" }, T);
    const dramaCard = (await within(regList).findByText("Drama Night", {}, T)).closest("li")!;
    fireEvent.click(within(dramaCard).getByRole("button", { name: "Cancel" }));
    const cancelDlg = await screen.findByRole("dialog", { name: "Cancel registration" }, T);
    expect(
      within(cancelDlg).getByText("A wallet payment is refunded to the wallet."),
    ).toBeVisible();
    fireEvent.click(within(cancelDlg).getByRole("button", { name: "Cancel registration" }));
    expect(await screen.findByText("Registration cancelled", {}, T)).toBeVisible();

    // 3. Full free event -> On the waitlist
    fireEvent.click(regBtn);
    const d3 = await screen.findByRole("dialog", { name: "Register for event" }, T);
    await within(d3).findByRole("option", { name: "Full Workshop" }, T);
    fireEvent.change(within(d3).getByLabelText(/Event/), { target: { value: fullId } });
    fireEvent.click(within(d3).getByRole("button", { name: "Confirm registration" }));
    expect(
      await screen.findByText("On the waitlist", { selector: "[role='status']" }, T),
    ).toBeVisible();

    // 4. Online registration -> providerReference never in guardian DOM or toast
    fireEvent.click(regBtn);
    const d4 = await screen.findByRole("dialog", { name: "Register for event" }, T);
    fireEvent.change(within(d4).getByLabelText(/Event/), { target: { value: onlineId } });
    fireEvent.change(within(d4).getByLabelText(/Payment method/), { target: { value: "online" } });
    fireEvent.change(within(d4).getByLabelText(/Provider reference/), {
      target: { value: "PAY-SECRET-M64-99" },
    });
    fireEvent.click(within(d4).getByRole("button", { name: "Confirm registration" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
    expect(await within(regList).findByText("Gala Recital", {}, T)).toBeVisible();
    expect(document.body).not.toHaveTextContent("PAY-SECRET-M64-99");
  });

  it("lets a Northbridge teacher check in online and offline (queued, replayed once), disables other writes offline, and awards & corrects house points", async () => {
    const teacher = persona(TENANT.northbridge, "teacher");
    const teacherUser = mockDb.users.find((u) => u.id === teacher.userId)!;
    const staffProfile = mockDb.roleProfiles.find(
      (r) =>
        r.tenantId === TENANT.northbridge &&
        r.personId === teacherUser.personId &&
        r.kind === "staff",
    )!;
    const nbEvents = mockDb.campusEvents.filter((e) => e.tenantId === TENANT.northbridge);
    const ev1 = nbEvents[0]!;
    const ev2 = nbEvents[1] ?? ev1;
    mockDb.eventRegistrations.push(
      {
        id: "01960000-0000-7000-8000-000000649821",
        tenantId: TENANT.northbridge,
        eventId: ev1.id,
        attendeeKind: "staff",
        attendeeRefId: staffProfile.id,
        guestName: null,
        status: "registered",
        ticketCount: 1,
        payment: "free",
        walletEntryId: null,
        providerReference: null,
        checkedInAt: null,
        clientId: null,
        createdAt: "2026-12-16T09:00:00Z",
        updatedAt: "2026-12-16T09:00:00Z",
      },
      {
        id: "01960000-0000-7000-8000-000000649822",
        tenantId: TENANT.northbridge,
        eventId: ev2.id,
        attendeeKind: "staff",
        attendeeRefId: staffProfile.id,
        guestName: null,
        status: "registered",
        ticketCount: 1,
        payment: "free",
        walletEntryId: null,
        providerReference: null,
        checkedInAt: null,
        clientId: null,
        createdAt: "2026-12-16T10:00:00Z",
        updatedAt: "2026-12-16T10:00:00Z",
      },
    );

    if (!mockDb.houses.some((h) => h.tenantId === TENANT.northbridge && h.active)) {
      mockDb.houses.push({
        id: "01960000-0000-7000-8000-000000649831",
        tenantId: TENANT.northbridge,
        name: "Oak",
        colour: "#2E7D32",
        active: true,
      });
    }
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-nb-door-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "My registrations" }, T));
      const checkInBtns = await screen.findAllByRole("button", { name: "Check in" }, T);
      await waitFor(() => expect(checkInBtns[0]).toBeEnabled(), T);

      // Online check-in
      fireEvent.click(checkInBtns[0]!);
      expect(await screen.findByText("Checked in", {}, T)).toBeVisible();

      // Offline check-in queues, other writes disabled, reconnect replays exactly once
      fetchSpy.mockClear();
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Register" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      const remainingBtn = await screen.findByRole("button", { name: "Check in" }, T);
      fireEvent.click(remainingBtn);
      expect(
        await screen.findByText("Saved on this device — sends when back online", {}, T),
      ).toBeVisible();

      setOnline(online, true);
      await waitFor(() => {
        const posts = fetchSpy.mock.calls.filter(([req, init]) => {
          const url = req instanceof Request ? req.url : String(req);
          const method = req instanceof Request ? req.method : init?.method;
          return url.includes("/check-in") && method === "POST";
        });
        expect(posts).toHaveLength(1);
      }, T);

      // Houses: award points and correct them (two entries; reason never in toast)
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Houses" }));
      const beforeCount = mockDb.housePoints.filter(
        (p) => p.tenantId === TENANT.northbridge,
      ).length;
      fireEvent.click(await screen.findByRole("button", { name: "Award points" }, T));
      const hpDlg = await screen.findByRole("dialog", { name: "Award house points" }, T);
      fireEvent.change(within(hpDlg).getByLabelText(/Points/), { target: { value: "15" } });
      fireEvent.change(within(hpDlg).getByLabelText(/Reason/), {
        target: { value: "Helping at assembly" },
      });
      fireEvent.click(within(hpDlg).getByRole("button", { name: "Save points" }));
      const hpToast = await screen.findByText("House points recorded", {}, T);
      expect(hpToast.textContent).not.toContain("Helping at assembly");

      const pointsList = await screen.findByRole("list", { name: "Latest house points" }, T);
      const awardedRow = (
        await within(pointsList).findByText("Helping at assembly", {}, T)
      ).closest("li")!;
      fireEvent.click(within(awardedRow).getByRole("button", { name: "Correct" }));
      const corDlg = await screen.findByRole("dialog", { name: "Correct house points" }, T);
      expect(within(corDlg).getByLabelText(/Points/)).toHaveValue("-15");
      fireEvent.click(within(corDlg).getByRole("button", { name: "Save points" }));
      expect(await screen.findByText("House point correction recorded", {}, T)).toBeVisible();
      expect(mockDb.housePoints.filter((p) => p.tenantId === TENANT.northbridge)).toHaveLength(
        beforeCount + 2,
      );
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("shows read screens only with no write controls to a viewer with m64.events.read only", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.northbridge, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter(
      (p) => !p.startsWith("m64.") || p === "m64.events.read",
    );
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    await screen.findByRole("list", { name: "Events" }, T);
    expect(
      screen.queryByRole("button", { name: /add event|edit|publish|complete|cancel/i }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Clubs" }));
    await screen.findByRole("list", { name: "Clubs" }, T);
    expect(
      screen.queryByRole("button", { name: /add club|edit|add member|leave/i }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "My registrations" }));
    await screen.findByRole("heading", { name: "My registrations" }, T);
    expect(
      screen.queryByRole("button", { name: /register|check in|cancel/i }),
    ).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Houses" }));
    await screen.findByRole("heading", { name: "House standings" }, T);
    expect(screen.queryByRole("button", { name: /award points|correct/i })).not.toBeInTheDocument();
  });
});
