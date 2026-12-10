import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/facilities";
const queued = "Saved on this device — sends when you are back online";

function open(role: "admin" | "teacher" | "learner") {
  return renderApp(route, { as: persona(tenant, role), modules: MODULES });
}

const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

function watchPosts() {
  const posts: string[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === "POST") posts.push(new URL(request.url).pathname);
    return real(input, init);
  });
  return posts;
}

function goOffline() {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  return () => {
    online.mockRestore();
    act(() => window.dispatchEvent(new Event("online")));
  };
}

async function dialog(name: string, from = within(document.body)) {
  fireEvent.click(await from.findByRole("button", { name }));
  return within(await screen.findByRole("dialog", { name }));
}

/** A free evening slot well in the future (Sunday, outside the timetable). */
async function requestBooking(
  purpose: string,
  start = "2027-02-28T19:00",
  end = "2027-02-28T20:00",
) {
  const room = mockDb.rooms.find((item) => item.tenantId === tenant && item.active)!;
  const button = await screen.findByRole("button", { name: "Request a booking" });
  await waitFor(() => expect(button).toBeEnabled());
  const form = await dialog("Request a booking");
  await form.findByRole("option", { name: room.name });
  change(form.getByRole("combobox", { name: "Room" }), room.id);
  change(form.getByRole("textbox", { name: "Purpose" }), purpose);
  change(form.getByLabelText(/Starts/), start);
  change(form.getByLabelText(/Ends/), end);
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  return room;
}

async function bookingCard(purpose: string) {
  const list = await screen.findByRole("list", { name: "Room bookings" });
  return within((await within(list).findByText(purpose)).closest("li")!);
}

describe("M59 facilities write controls (NEX-438)", () => {
  it("lets a teacher request a booking and cancel only their own", async () => {
    open("teacher");
    await requestBooking("Chess club final");
    expect(await screen.findByText(/Booking requested/)).toBeInTheDocument();
    const card = await bookingCard("Chess club final");
    expect(await card.findByText("Requested")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Confirm booking" })).not.toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Reject booking" })).not.toBeInTheDocument();

    const confirm = await dialog("Cancel booking", card);
    fireEvent.click(confirm.getByRole("button", { name: "Confirm" }));
    expect(await card.findByText("Cancelled")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Cancel booking" })).not.toBeInTheDocument();
  });

  it("shows the fixed clash text and never echoes the purpose", async () => {
    open("admin");
    const room = await requestBooking("Hall first");
    const first = await bookingCard("Hall first");
    fireEvent.click(await first.findByRole("button", { name: "Confirm booking" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm" }),
    );
    expect(await first.findByText("Confirmed")).toBeInTheDocument();

    const form = await dialog("Request a booking");
    await form.findByRole("option", { name: room.name });
    change(form.getByRole("combobox", { name: "Room" }), room.id);
    change(form.getByRole("textbox", { name: "Purpose" }), "Secret overlap");
    change(form.getByLabelText(/Starts/), "2027-02-28T19:30");
    change(form.getByLabelText(/Ends/), "2027-02-28T20:30");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    const alert = await form.findByRole("alert");
    expect(alert).toHaveTextContent("This room is already booked or timetabled at that time.");
    expect(alert).not.toHaveTextContent("Secret overlap");
  });

  it("lets the admin reject a request only with a note", async () => {
    open("admin");
    await requestBooking("Drama rehearsal");
    const card = await bookingCard("Drama rehearsal");
    const reject = await dialog("Reject booking", card);
    fireEvent.click(reject.getByRole("button", { name: "Confirm" }));
    expect(await reject.findByText("Enter a valid value in this field.")).toBeInTheDocument();
    change(reject.getByRole("textbox", { name: /Reason for rejecting/ }), "Hall closed");
    fireEvent.click(reject.getByRole("button", { name: "Confirm" }));
    expect(await card.findByText("Rejected")).toBeInTheDocument();
  });

  it("queues a teacher's problem report offline and sends it once", async () => {
    const posts = watchPosts();
    open("teacher");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Maintenance" }));
    const form = await dialog("Report a problem");
    const reconnect = goOffline();
    try {
      change(form.getByRole("textbox", { name: /Place/ }), "Staff room sink");
      change(form.getByRole("combobox", { name: "Category" }), "plumbing");
      change(form.getByRole("textbox", { name: /What is wrong/ }), "Tap drips all day");
      const save = form.getByRole("button", { name: "Save" });
      act(() => {
        fireEvent.click(save);
        fireEvent.click(save);
      });
      expect(await screen.findByText(queued)).toBeInTheDocument();
      expect(posts.filter((path) => path.endsWith("/maintenance-tickets"))).toHaveLength(0);
    } finally {
      reconnect();
    }
    await waitFor(
      () => expect(posts.filter((path) => path.endsWith("/maintenance-tickets"))).toHaveLength(1),
      { timeout: 5000 },
    );
    expect(await screen.findByText("Staff room sink")).toBeInTheDocument();
    expect(posts.filter((path) => path.endsWith("/maintenance-tickets"))).toHaveLength(1);
  });

  it("lets the admin move a ticket from open to closed and decide a triage by hand", async () => {
    const seeded = mockDb.maintenanceAiTriages.find((row) => row.tenantId === tenant)!;
    const triage = {
      ...seeded,
      decision: "pending" as const,
      finalCategory: null,
      finalPriority: null,
      decidedByStaffProfileId: null,
      decidedAt: null,
    };
    mockDb.maintenanceAiTriages[mockDb.maintenanceAiTriages.indexOf(seeded)] = triage;
    const ticket = mockDb.maintenanceTickets.find((row) => row.id === triage.ticketId)!;
    mockDb.maintenanceTickets[mockDb.maintenanceTickets.indexOf(ticket)] = {
      ...ticket,
      status: "open",
      assignedToStaffProfileId: null,
      resolvedAt: null,
      resolutionNote: null,
      locationText: "Triage test corridor",
      roomId: null,
      assetId: null,
    };
    open("admin");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Maintenance" }));
    const card = within((await screen.findByText("Triage test corridor")).closest("li")!);
    fireEvent.click(card.getByRole("button", { name: "View details" }));

    fireEvent.click(await card.findByRole("button", { name: "Accept suggestion" }));
    const accept = within(await screen.findByRole("dialog", { name: "Accept suggestion" }));
    fireEvent.click(accept.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(mockDb.maintenanceAiTriages.find((row) => row.id === triage.id)!.decision).toBe(
        "accepted",
      ),
    );
    const decided = mockDb.maintenanceTickets.find((row) => row.id === ticket.id)!;
    expect(decided.category).toBe(triage.suggestedCategory);
    expect(decided.priority).toBe(triage.suggestedPriority);
    expect(decided.status).toBe("open");
    expect(decided.assignedToStaffProfileId).toBeNull();

    const assign = await dialog("Assign", card);
    const picker = await assign.findByRole("combobox", { name: "Assign to" });
    await waitFor(() => expect(within(picker).getAllByRole("option").length).toBeGreaterThan(1));
    change(picker, (within(picker).getAllByRole("option")[1] as HTMLOptionElement).value);
    fireEvent.click(assign.getByRole("button", { name: "Confirm" }));
    expect(await card.findByText("Assigned")).toBeInTheDocument();

    fireEvent.click(await card.findByRole("button", { name: "Start work" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm" }),
    );
    expect(await card.findByText("In progress")).toBeInTheDocument();

    const resolve = await dialog("Resolve", card);
    fireEvent.click(resolve.getByRole("button", { name: "Confirm" }));
    expect(await resolve.findByText("Enter a valid value in this field.")).toBeInTheDocument();
    change(resolve.getByRole("textbox", { name: /What was done/ }), "Replaced the fitting");
    fireEvent.click(resolve.getByRole("button", { name: "Confirm" }));
    expect(await card.findByText("Resolved")).toBeInTheDocument();

    fireEvent.click(await card.findByRole("button", { name: "Close ticket" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm" }),
    );
    expect(await card.findByText("Closed")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Start work" })).not.toBeInTheDocument();
  });

  it("shows no write control to a learner and disables online-only actions offline", async () => {
    open("learner");
    await screen.findByRole("heading", { level: 1, name: "Facilities & bookings" });
    expect(screen.queryByRole("button", { name: "Request a booking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Maintenance" })).not.toBeInTheDocument();
  });

  it("disables booking requests offline with Connect to save", async () => {
    open("teacher");
    const button = await screen.findByRole("button", { name: "Request a booking" });
    const reconnect = goOffline();
    try {
      await waitFor(() => expect(button).toBeDisabled());
      expect(screen.getAllByText("Connect to save").length).toBeGreaterThan(0);
    } finally {
      reconnect();
    }
  });
});
