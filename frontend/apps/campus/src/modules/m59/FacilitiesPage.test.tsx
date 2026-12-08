import { formatDate } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/facilities";
const pageTitle = "Facilities & bookings";

describe("FacilitiesPage (M59)", () => {
  it("shows a Riverside teacher only their own room bookings", async () => {
    const teacher = persona(tenant, "teacher");
    const teacherPerson = mockDb.users.find((user) => user.id === teacher.userId)!.personId;
    const bookings = mockDb.facilityBookings.filter((booking) => booking.tenantId === tenant);
    const own = bookings.filter((booking) => booking.bookedByPersonId === teacherPerson);
    const others = bookings.filter((booking) => booking.bookedByPersonId !== teacherPerson);
    expect(own.length).toBeGreaterThan(0);
    expect(others.length).toBeGreaterThan(0);

    const { router } = renderApp(route, { as: teacher, modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: pageTitle })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    expect(screen.getByRole("tab", { name: "Maintenance" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Plans" })).not.toBeInTheDocument();

    const list = await screen.findByRole("list", { name: "Room bookings" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(own.length);
    for (const booking of own) {
      expect(within(list).getByText(booking.purpose)).toBeInTheDocument();
    }
    for (const booking of others) {
      expect(within(list).queryByText(booking.purpose)).not.toBeInTheDocument();
    }
    const booking = own[0]!;
    const room = mockDb.rooms.find((item) => item.id === booking.roomId)!;
    const card = within(list)
      .getAllByRole("listitem")
      .find((item) => within(item).queryByText(booking.purpose))!;
    expect(await within(card).findByRole("heading", { name: room.name })).toBeInTheDocument();
    expect(document.title).not.toContain(room.name);
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
  });

  it("shows all Riverside bookings, rejection reasons and plans to an admin", async () => {
    const index = mockDb.facilityBookings.findIndex((booking) => booking.tenantId === tenant);
    const booking = mockDb.facilityBookings[index]!;
    const staff = mockDb.roleProfiles.find(
      (profile) => profile.tenantId === tenant && profile.kind === "staff",
    )!;
    const rejected = {
      ...booking,
      status: "rejected",
      decidedByStaffProfileId: staff.id,
      decidedAt: booking.updatedAt,
      rejectionNote: "The room is reserved for an institution event.",
    } as const;
    mockDb.facilityBookings[index] = rejected;

    const bookings = mockDb.facilityBookings.filter((booking) => booking.tenantId === tenant);
    const plans = mockDb.maintenancePlans.filter((plan) => plan.tenantId === tenant);
    const plan = plans[0]!;

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });

    const bookingList = await screen.findByRole("list", { name: "Room bookings" });
    expect(within(bookingList).getAllByRole("listitem")).toHaveLength(bookings.length);
    for (const booking of bookings) {
      expect(within(bookingList).getByText(booking.purpose)).toBeInTheDocument();
    }
    expect(within(bookingList).getByText("Rejected")).toBeInTheDocument();
    expect(
      within(bookingList).getByText(`Reason for rejection: ${rejected.rejectionNote}`),
    ).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Plans" }));
    const planList = await screen.findByRole("list", { name: "Maintenance plans" });
    expect(within(planList).getAllByRole("listitem")).toHaveLength(plans.length);
    const planCard = within(planList)
      .getAllByRole("listitem")
      .find((item) => within(item).queryByRole("heading", { name: plan.title }))!;
    expect(
      within(planCard).getByText(`Next due ${formatDate(plan.nextDueOn, { locale: "en-GB" })}`),
    ).toBeInTheDocument();
    expect(within(planCard).getByText(plan.active ? "Active" : "Inactive")).toBeInTheDocument();
  });

  it("shows only Bookings with booking read permission alone", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter(
            (permission) => !permission.startsWith("m59.") || permission === "m59.booking.read",
          ),
        };
      }
    }

    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    expect(await screen.findByRole("tab", { name: "Bookings" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Maintenance" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Plans" })).not.toBeInTheDocument();
  });

  it("opens only their own bookings from the menu for a Riverside learner", async () => {
    const as = persona(tenant, "learner");
    const person = mockDb.users.find((user) => user.id === as.userId)!.personId;
    const index = mockDb.facilityBookings.findIndex((booking) => booking.tenantId === tenant);
    mockDb.facilityBookings[index] = {
      ...mockDb.facilityBookings[index]!,
      bookedByPersonId: person,
      purpose: "Study group booking",
    };
    const bookings = mockDb.facilityBookings.filter((booking) => booking.tenantId === tenant);
    const own = bookings.filter((booking) => booking.bookedByPersonId === person);
    const others = bookings.filter((booking) => booking.bookedByPersonId !== person);
    expect(own.length).toBeGreaterThan(0);
    expect(others.length).toBeGreaterThan(0);

    const requested: string[] = [];
    const fetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      requested.push(url);
      return fetch(input, init);
    });

    try {
      const { router } = renderApp("/", { as, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      fireEvent.click(await within(nav).findByRole("link", { name: pageTitle }));
      const list = await screen.findByRole("list", { name: "Room bookings" });
      expect(router.state.location.pathname).toBe(route);
      expect(screen.getByRole("tab", { name: "Bookings", selected: true })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Maintenance" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Plans" })).not.toBeInTheDocument();
      expect(within(list).getAllByRole("listitem")).toHaveLength(own.length);
      for (const booking of own) {
        expect(within(list).getByText(booking.purpose)).toBeInTheDocument();
      }
      for (const booking of others) {
        expect(within(list).queryByText(booking.purpose)).not.toBeInTheDocument();
      }
      expect(requested.some((url) => url.includes("/facility-bookings"))).toBe(true);
      const maintenanceEndpoint = /\/maintenance-(tickets|plans|ai-triages)/;
      expect(requested.filter((url) => maintenanceEndpoint.test(url))).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it("hides the menu entry and blocks the route for a Riverside guardian", async () => {
    const as = persona(tenant, "guardian");
    const initial = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByRole("link", { name: pageTitle })).not.toBeInTheDocument();
    initial.unmount();

    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });

  it("shows cached room bookings and room names with the offline note", async () => {
    const as = persona(tenant, "teacher");
    const person = mockDb.users.find((user) => user.id === as.userId)!.personId;
    const booking = mockDb.facilityBookings.find(
      (item) => item.tenantId === tenant && item.bookedByPersonId === person,
    )!;
    const room = mockDb.rooms.find((item) => item.id === booking.roomId)!;
    const db = freshDb();
    const initial = renderApp(route, { as, modules: MODULES, db });
    expect(await screen.findByText(booking.purpose)).toBeInTheDocument();
    expect(await screen.findAllByRole("heading", { name: room.name })).not.toHaveLength(0);

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: as.tenantId, userId: as.userId },
          PERSIST_CACHE_KEY,
        );
        const queries = cached?.data.clientState.queries ?? [];
        expect(queries.some((query) => query.queryKey.includes("facility-bookings"))).toBe(true);
        expect(queries.some((query) => query.queryKey.includes("rooms"))).toBe(true);
      },
      { timeout: 5000 },
    );

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      initial.unmount();

      renderApp(route, { as, modules: MODULES, db });
      expect(
        await screen.findByText(
          "You are offline. Previously loaded information is available where saved.",
        ),
      ).toBeInTheDocument();
      const list = await screen.findByRole("list", { name: "Room bookings" });
      const card = within(list)
        .getAllByRole("listitem")
        .find((item) => within(item).queryByText(booking.purpose))!;
      expect(within(card).getByRole("heading", { name: room.name })).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows an empty state for each list with no records", async () => {
    mockDb.facilityBookings.splice(0);
    mockDb.maintenanceTickets.splice(0);
    mockDb.maintenancePlans.splice(0);

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    expect(await screen.findByText("No room bookings yet.")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Maintenance" }));
    expect(await screen.findByText("No maintenance tickets yet.")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Plans" }));
    expect(await screen.findByText("No maintenance plans yet.")).toBeInTheDocument();
  });
});
