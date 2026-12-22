import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;

beforeAll(async () => {
  await MODULES.find((m) => m.moduleId === "M68")?.load();
}, 20_000);
afterEach(() => resetMockDb());

async function openCard(host: string) {
  const heading = await screen.findByRole("heading", { name: host }, T);
  const card = heading.closest("li")!;
  fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
  return card;
}

it("reads the hours of an opened card only and follows an approval", async () => {
  const internship = mockDb.internships.find((row) => row.hostName === "Cloudfern Labs")!;
  internship.requiredHours = 180;
  const weeks = mockDb.logbookEntries.filter((row) => row.internshipId === internship.id);
  const statuses = ["approved", "submitted", "returned"] as const;
  weeks.forEach((row, index) => {
    row.status = statuses[index]!;
    row.hours = [30.5, 8.25, 40][index]!;
    row.approvedAt = index === 0 ? row.updatedAt : null;
    row.supervisorComment = index === 2 ? "Please add detail" : null;
  });
  expect(weeks).toHaveLength(3);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const hourReads = () =>
    fetchSpy.mock.calls.filter(([request]) =>
      (request instanceof Request ? request.url : String(request)).endsWith("/hours"),
    ).length;
  try {
    renderApp("/campus/internships", {
      as: persona(TENANT.northbridge, "admin"),
      modules: MODULES,
    });
    await screen.findByRole("heading", { name: "Cloudfern Labs" }, T);
    expect(hourReads()).toBe(0);
    let card = await openCard("Cloudfern Labs");
    expect(await within(card).findByText("Approved hours: 30.5 of 180", {}, T)).toBeVisible();
    expect(within(card).getByText("Waiting for approval: 8.25")).toBeVisible();
    expect(hourReads()).toBe(1);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }, T));
    expect(await screen.findByText("Week approved", {}, T)).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Internships" }));
    card = await openCard("Cloudfern Labs");
    expect(await within(card).findByText("Approved hours: 38.75 of 180", {}, T)).toBeVisible();
    await waitFor(() => expect(within(card).queryByText(/Waiting for approval/)).toBeNull(), T);
  } finally {
    fetchSpy.mockRestore();
  }
});
