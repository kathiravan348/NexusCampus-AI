import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
afterEach(resetMockDb);

async function openCamp(role: "admin" | "guardian") {
  renderApp("/campus/trips", {
    as: persona(TENANT.riverside, role),
    modules: MODULES,
    db: freshDb(),
  });
  const list = await screen.findByRole("list", { name: "Trips" }, T);
  const card = within(list).getByText("Outdoor learning camp").closest("li") as HTMLElement;
  fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
  return card;
}

describe("Trip readiness list (NEX-837)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows safety items apart from the others and names them when the start is refused", async () => {
    const card = await openCamp("admin");
    const section = await within(card).findByRole("region", { name: "Ready to leave" }, T);
    expect(within(section).getByText("Not ready")).toBeVisible();
    const safety = within(section).getByRole("list", { name: /^Safety/ });
    const duty = within(safety).getByText("Staff on duty every night").closest("li")!;
    expect(within(duty).getByText("Open")).toBeVisible();
    const consent = within(safety).getByText("Consent of every traveller").closest("li")!;
    expect(within(consent).getByText("Done")).toBeVisible();
    const other = within(section).getByRole("list", { name: /^Other items/ });
    expect(within(other).getByText("Trip cost paid or waived")).toBeVisible();

    fireEvent.click(within(card).getByRole("button", { name: "Start trip" }));
    const alert = await within(card).findByRole("alert", {}, T);
    expect(alert).toHaveTextContent("The trip cannot go on while these safety items are open.");
    expect(within(card).getAllByText("Staff on duty every night")).toHaveLength(2);
  });

  it("is not shown to a family", async () => {
    const card = await openCamp("guardian");
    await within(card).findByRole("region", { name: "Counts of your child" }, T);
    expect(within(card).queryByRole("region", { name: "Ready to leave" })).toBeNull();
  });
});
