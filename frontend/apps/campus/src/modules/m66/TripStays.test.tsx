import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 overnight stays UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("plans rooms and night duty, assigns a learner to a room and shows night check counts", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const campCard = within(tripList)
      .getByText("Outdoor learning camp")
      .closest("li") as HTMLElement;
    fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));

    const staysSection = await screen.findByRole("region", { name: "Overnight stays" }, T);
    fireEvent.click(within(staysSection).getByRole("button", { name: "Set up rooms and duty" }));

    const dialog = await screen.findByRole("dialog", { name: "Rooms and night duty" }, T);
    fireEvent.change(within(dialog).getByLabelText(/Stay place 1/), {
      target: { value: "Coastal Lodge" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Room 1/), { target: { value: "Room 101" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Rooms and night duty saved.", {}, T);
    const roomList = within(staysSection).getByRole("list", { name: "Overnight stays" });
    expect(within(roomList).getByText("Coastal Lodge · Room 101")).toBeVisible();
    expect(within(staysSection).getByText("Night and morning checks")).toBeVisible();
    expect(within(staysSection).getByRole("button", { name: "Print room list" })).toBeVisible();

    fireEvent.click(within(staysSection).getByRole("button", { name: "Save room" }));
    await screen.findByText("Room assignment saved.", {}, T);
    expect(within(roomList).getByText("1 / 4 beds")).toBeVisible();
  });
});
