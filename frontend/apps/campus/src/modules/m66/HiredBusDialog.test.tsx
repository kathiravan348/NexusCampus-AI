import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 HiredBusDialog UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("records a hired bus and opens the learner-free driver sheet", async () => {
    const db = freshDb();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Outdoor learning camp").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const groupsSection = await screen.findByRole("region", { name: "Buses and groups" }, T);
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Set up buses & groups" }));
    const gDialog = await screen.findByRole("dialog", { name: "Set up trip buses and groups" }, T);
    fireEvent.change(within(gDialog).getByLabelText(/Bus label/), {
      target: { value: "Coach 1" },
    });
    fireEvent.click(within(gDialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Trip buses and groups saved.", {}, T);

    const travelSection = await screen.findByRole(
      "region",
      { name: "Long journeys and hired buses" },
      T,
    );
    const hiredBtn = await within(travelSection).findByRole(
      "button",
      { name: "Record hired bus" },
      T,
    );
    fireEvent.click(hiredBtn);
    const hDialog = await screen.findByRole("dialog", { name: /Hired bus details/ }, T);
    fireEvent.change(within(hDialog).getByLabelText("Bus company"), {
      target: { value: "Premier Coaches" },
    });
    fireEvent.change(within(hDialog).getByLabelText("Vehicle plate"), {
      target: { value: "UK26BUS" },
    });
    fireEvent.change(within(hDialog).getByLabelText("Driver name (sealed)"), {
      target: { value: "Sam Coach" },
    });
    fireEvent.change(within(hDialog).getByLabelText("Driver phone (sealed)"), {
      target: { value: "+447700900111" },
    });
    fireEvent.change(within(hDialog).getByLabelText("School contact phone (for driver sheet)"), {
      target: { value: "+442079460000" },
    });
    fireEvent.click(within(hDialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Hired bus details saved.", {}, T)).toBeVisible();

    fireEvent.click(within(travelSection).getByRole("button", { name: "Driver sheet" }));
    const sheetDialog = await screen.findByRole("dialog", { name: "Driver route sheet" }, T);
    expect(await within(sheetDialog).findByText(/\+442079460000/, {}, T)).toBeVisible();
    expect(within(sheetDialog).queryByText(/Mia/)).toBeNull();
  });
});
