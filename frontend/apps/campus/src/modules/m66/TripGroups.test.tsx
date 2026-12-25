import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M66 trip buses, groups, placements and student bus leader UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("sets up buses and groups, places participants and shows bus/group counts on checkpoints", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const campCard = within(tripList)
      .getByText("Outdoor learning camp")
      .closest("li") as HTMLElement;
    fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));

    const groupsSection = await screen.findByRole("region", { name: "Buses and groups" }, T);
    expect(
      within(groupsSection).getByText("No trip buses or groups planned for this version yet."),
    ).toBeVisible();

    // Open TripGroupDialog and create 1 bus + 1 group.
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Set up buses & groups" }));
    const dialog = await screen.findByRole("dialog", { name: "Set up trip buses and groups" }, T);
    fireEvent.change(within(dialog).getByLabelText(/Bus label/), { target: { value: "Coach 1" } });
    fireEvent.change(within(dialog).getByLabelText(/Seats/), { target: { value: "20" } });
    // The group stays on Coach 1 when the bus listed before it is removed.
    fireEvent.click(within(dialog).getByRole("button", { name: "Add bus" }));
    fireEvent.change(within(dialog).getAllByLabelText(/Bus label/)[1]!, {
      target: { value: "Coach 1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add group" }));
    fireEvent.change(within(dialog).getByLabelText(/^Bus$/), { target: { value: "1" } });
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Remove bus" })[0]!);
    expect(within(dialog).getByLabelText(/^Bus$/)).toHaveValue("0");
    fireEvent.change(within(dialog).getByLabelText(/Seats/), { target: { value: "20" } });
    fireEvent.change(within(dialog).getByLabelText(/Group label/), { target: { value: "Oak" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Trip buses and groups saved.", {}, T);
    const busList = within(groupsSection).getByRole("list", { name: "Trip buses" });
    expect(within(busList).getByText("Coach 1")).toBeVisible();
    expect(within(busList).getByText("0/20 seats")).toBeVisible();

    // Place Mia (first participant) on Coach 1 / Oak.
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Place" }));
    await screen.findByText("Placement recorded.", {}, T);
    expect(within(groupsSection).getByText("1/20 seats")).toBeVisible();

    // Student leader of the bus: chosen with a minimum age, then ended.
    const trip = mockDb.trips.find((row) => row.title === "Outdoor learning camp")!;
    const mia = mockDb.learners.find((l) => l.id === trip.learnerIds[0])!;
    mockDb.people.find((p) => p.id === mia.personId)!.dateOfBirth = "2009-01-01";
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Student leader" }));
    const leader = await screen.findByRole("dialog", { name: "Student leader of Coach 1" }, T);
    fireEvent.change(within(leader).getByLabelText(/Minimum age/), { target: { value: "15" } });
    fireEvent.click(within(leader).getByRole("button", { name: "Save" }));
    await screen.findByText("Student leader saved.", {}, T);
    expect(within(groupsSection).getByText(/^Student leader: /)).toBeVisible();
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Student leader" }));
    const ending = await screen.findByRole("dialog", { name: "Student leader of Coach 1" }, T);
    fireEvent.click(within(ending).getByRole("button", { name: "End duty" }));
    await screen.findByText("Student leader duty ended.", {}, T);
    expect(within(groupsSection).queryByText(/^Student leader: /)).toBeNull();
  });
});
