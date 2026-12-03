import type { ClassSession } from "@nexus/contracts";
import {
  CLASS_SESSION,
  LEARNER,
  mockDb,
  PACK_PURCHASE,
  SESSION_BOOKING,
  TENANT,
} from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SessionBookings } from "./SessionBookings";

// 14:00 on 3 December in Asia/Singapore: the scheduled studio session starts on 7 December.
const FROZEN_AT = new Date("2026-12-03T06:00:00Z");
const EXTRA = "cls-hm-extra";
const ETHAN_PACK = "ppu-hm-ethan";

const session = (id: string) => mockDb.classSessions.find((row) => row.id === id)!;
const purchase = (id: string) => mockDb.packPurchases.find((row) => row.id === id)!;
const bookingsOf = (sessionId: string, learnerId: string) =>
  mockDb.sessionBookings.filter(
    (row) => row.sessionId === sessionId && row.learnerId === learnerId,
  );

function renderBookings(row: ClassSession, role = "admin") {
  signInAs(persona(TENANT.harmony, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SessionBookings session={row} title="Piano lesson" />
    </AppProviders>,
  );
}

async function choose(label: string, value: string) {
  const select = await screen.findByLabelText(label);
  await waitFor(() =>
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toContain(value),
  );
  fireEvent.change(select, { target: { value } });
}

describe("SessionBookings", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FROZEN_AT);
    const scheduled = session(CLASS_SESSION.hmScheduled);
    mockDb.classSessions.push({
      ...scheduled,
      id: EXTRA,
      startsAt: "2026-12-10T08:00:00Z",
      endsAt: "2026-12-10T08:45:00Z",
    });
    mockDb.packPurchases.push({
      ...purchase(PACK_PURCHASE.hmActive),
      id: ETHAN_PACK,
      learnerId: LEARNER.hmEthan,
      sessionsUsed: 0,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a no-show that used a pack session and the booked count", async () => {
    const missed = mockDb.sessionBookings.find((row) => row.status === "no_show")!;
    renderBookings(session(missed.sessionId));
    expect(await screen.findByRole("heading", { name: "Piano lesson" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Bookings" });
    expect(within(list).getByText("No-show")).toBeInTheDocument();
    expect(within(list).getByText("Uses a session from the pack")).toBeInTheDocument();
    expect(within(list).queryByText("Make-up for an earlier booking")).not.toBeInTheDocument();
    expect(screen.getByText("1 of 4 places booked")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Book a learner" })).not.toBeInTheDocument();
  });

  it("books a learner offline and sends the booking once when back online", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderBookings(session(EXTRA));
      await choose("Learner", LEARNER.hmEthan);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      fireEvent.click(screen.getByRole("button", { name: "Book" }));
      expect(
        await screen.findByText("Saved on this device. It will send when you are back online."),
      ).toBeInTheDocument();
      expect(bookingsOf(EXTRA, LEARNER.hmEthan)).toHaveLength(0);

      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(bookingsOf(EXTRA, LEARNER.hmEthan)).toHaveLength(1));
      expect(bookingsOf(EXTRA, LEARNER.hmEthan)[0]).toMatchObject({
        status: "booked",
        deductsSession: true,
      });
      expect(purchase(ETHAN_PACK).sessionsUsed).toBe(1);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("books a make-up for an institution-cancelled session without using a pack session", async () => {
    const used = purchase(PACK_PURCHASE.hmActive).sessionsUsed;
    renderBookings(session(EXTRA));
    await choose("Learner", LEARNER.hmChloe);
    await choose("Make-up for", SESSION_BOOKING.hmInstitutionCancelled);
    const makeUp = screen.getByLabelText("Make-up for");
    expect(within(makeUp).getAllByRole("option")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(await screen.findByText("The learner is booked.")).toBeInTheDocument();
    expect(bookingsOf(EXTRA, LEARNER.hmChloe)[0]).toMatchObject({
      deductsSession: false,
      makeUpForBookingId: SESSION_BOOKING.hmInstitutionCancelled,
    });
    expect(purchase(PACK_PURCHASE.hmActive).sessionsUsed).toBe(used);
  });

  it("cancels a booked place for the institution after asking who cancels", async () => {
    renderBookings(session(CLASS_SESSION.hmScheduled));
    const list = await screen.findByRole("list", { name: "Bookings" });
    fireEvent.click(await within(list).findByRole("button", { name: "Cancel booking" }));
    expect(within(list).getByText("Who cancels?")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "The institution cancels" }));
    const booked = () => mockDb.sessionBookings.find((row) => row.id === SESSION_BOOKING.hmBooked)!;
    await waitFor(() => expect(booked().status).toBe("cancelled_by_institution"));
    await waitFor(() =>
      expect(
        within(list).queryByRole("button", { name: "Cancel booking" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows a teacher the bookings with no write controls", async () => {
    renderBookings(session(CLASS_SESSION.hmScheduled), "teacher");
    const list = await screen.findByRole("list", { name: "Bookings" });
    expect(within(list).getByText("Booked")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Cancel booking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Book a learner" })).not.toBeInTheDocument();
  });
});
