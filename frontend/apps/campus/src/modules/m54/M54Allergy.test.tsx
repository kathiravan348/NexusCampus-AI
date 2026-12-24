import type { Allergy } from "@nexus/contracts";
import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const PROMPT = "Allergy check: ask the nurse or a guardian first, then write who agreed and why";
let online: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => {
  online.mockRestore();
  act(() => window.dispatchEvent(new Event("online")));
  resetMockDb();
});

const sales = () => mockDb.posSales.filter((row) => row.tenantId === TENANT.northbridge).length;
const item = (gluten: boolean) =>
  mockDb.menuItems.find(
    (row) =>
      row.tenantId === TENANT.northbridge &&
      row.active &&
      row.allergenTags.includes("gluten") === gluten &&
      (gluten || row.allergenTags.length === 0),
  )!;

/** Opens the till for a learner with a gluten allergy of this severity. */
async function openTill(severity: Allergy["severity"]) {
  const card = mockDb.campusCards.find(
    (row) =>
      row.tenantId === TENANT.northbridge &&
      row.status === "active" &&
      row.holderKind === "learner",
  )!;
  const profile = mockDb.roleProfiles.find((row) => row.id === card.holderRefId)!;
  const learner = mockDb.learners.find((row) => row.personId === profile.personId)!;
  mockDb.allergies.push({
    ...mockDb.allergies[0]!,
    id: "alg-test",
    tenantId: TENANT.northbridge,
    learnerId: learner.id,
    allergenTags: ["gluten"],
    severity,
  });
  renderApp("/campus/canteen", {
    as: persona(TENANT.northbridge, "admin"),
    modules: MODULES,
    db: freshDb(),
  });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Sales" }, T));
  const open = await screen.findByRole("button", { name: "Record sale" }, T);
  await waitFor(() => expect(open).toBeEnabled(), T);
  fireEvent.click(open);
  const dialog = within(await screen.findByRole("dialog", { name: "Record till sale" }, T));
  const buyer = dialog.getByLabelText<HTMLSelectElement>(/Buyer/);
  await waitFor(() => expect(buyer.options.length).toBeGreaterThan(1), T);
  fireEvent.change(buyer, { target: { value: card.id } });
  const choose = (id: string) =>
    fireEvent.change(dialog.getByLabelText(/Item/), { target: { value: id } });
  const save = (name = "Save sale") => fireEvent.click(dialog.getByRole("button", { name }));
  return { dialog, choose, save };
}

it("blocks a severe match with no way to confirm it, and sells another item", async () => {
  const { dialog, choose, save } = await openTill("severe");
  const before = sales();
  choose(item(true).id);
  save();
  const blocked = await dialog.findByText(/The allergy check blocks this sale/, {}, T);
  expect(blocked.textContent).not.toMatch(/gluten|severe/i);
  expect(dialog.queryByLabelText(/Who agreed/)).not.toBeInTheDocument();
  expect(sales()).toBe(before);

  choose(item(false).id);
  save();
  await waitFor(() => expect(sales()).toBe(before + 1), T);
});

it("forgets a confirmation when the item changes", async () => {
  const { dialog, choose, save } = await openTill("mild");
  choose(item(true).id);
  save();
  expect(await dialog.findByText(PROMPT, {}, T)).toBeVisible();
  fireEvent.change(dialog.getByLabelText(/Who agreed, and why/), { target: { value: "Nurse" } });
  choose(item(false).id);
  expect(dialog.queryByText(PROMPT)).not.toBeInTheDocument();
  choose(item(true).id);
  save();
  expect(await dialog.findByText(PROMPT, {}, T)).toBeVisible();
  expect(dialog.getByLabelText(/Who agreed, and why/)).toHaveValue("");
});

it("does not charge twice when the answer was lost and staff try again", async () => {
  const { choose, dialog, save } = await openTill("mild");
  choose(item(true).id);
  save();
  fireEvent.change(await dialog.findByLabelText(/Who agreed, and why/, {}, T), {
    target: { value: "Nurse" },
  });
  const before = sales();
  const real = globalThis.fetch;
  const lost = vi.spyOn(globalThis, "fetch").mockImplementation(async (...args) => {
    const answer = await real(...args);
    if (String(args[0] instanceof Request ? args[0].url : args[0]).includes("/pos-sales"))
      throw new TypeError("Failed to fetch");
    return answer;
  });
  save("Override and save sale");
  expect(await dialog.findByText(/The allergy check needs a connection/, {}, T)).toBeVisible();
  expect(sales()).toBe(before + 1);
  lost.mockRestore();

  save();
  await screen.findByText("Sale recorded", {}, T);
  expect(sales()).toBe(before + 1);
});

it("does not sell a learner an item with allergens while offline", async () => {
  const { dialog, choose, save } = await openTill("severe");
  const before = sales();
  online.mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  choose(item(true).id);
  save();
  expect(await dialog.findByText(/The allergy check needs a connection/, {}, T)).toBeVisible();

  choose(item(false).id);
  save();
  expect(
    await screen.findByText("Saved on this device — sends when back online", {}, T),
  ).toBeVisible();
  expect(sales()).toBe(before);
});
