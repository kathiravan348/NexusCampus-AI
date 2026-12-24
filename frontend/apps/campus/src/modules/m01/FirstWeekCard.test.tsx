import type { AcademicCalendar, Campus } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

async function openCard(now: string) {
  vi.setSystemTime(new Date(now));
  renderApp("/setup", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  await screen.findByRole("heading", { level: 1, name: "Institution setup" });
  const tab = screen.getByRole("tab", { name: "Calendar" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  return screen.findByRole("heading", { name: "First teaching day" });
}

function setUp(change: Partial<AcademicCalendar>, zones: Readonly<Record<number, string>> = {}) {
  const year = mockDb.calendars.find((c) => c.tenantId === TENANT.riverside)!;
  Object.assign(year, change);
  (mockDb.campuses as Campus[])
    .filter((c) => c.institutionId === year.institutionId)
    .forEach((campus, index) => {
      campus.timeZone = zones[index] ?? null;
      campus.name = `Campus ${index + 1}`;
    });
}

describe("FirstWeekCard", () => {
  it("counts from each campus's own day and warns about another time zone", async () => {
    // Tuesday 1 September 2026; at 22:00 UTC on 31 August it is already that day in Kolkata, not yet in London.
    const term = { id: "p1", kind: "term" as const, name: "Term 1" };
    setUp(
      {
        startsOn: "2026-09-01",
        periods: [{ ...term, startsOn: "2026-09-01", endsOn: "2026-12-18" }],
        holidays: [],
      },
      { 1: "Asia/Kolkata" },
    );
    await openCard("2026-08-31T22:00:00Z");
    const row = (name: string) => screen.getByText(name).closest("li")!;
    expect(within(row("Campus 1")).getByText("In 1 day")).toBeInTheDocument();
    expect(within(row("Campus 2")).getByText("Today")).toBeInTheDocument();
    expect(screen.getByText(/Campus 2 uses Asia\/Kolkata/)).toBeInTheDocument();
  });

  it("warns when a term has no teaching day", async () => {
    const term = { id: "p1", kind: "term" as const, name: "Weekend term" };
    setUp({
      startsOn: "2026-09-01",
      periods: [
        { ...term, startsOn: "2026-09-05", endsOn: "2026-09-06" },
        { ...term, id: "p2", name: "Term 2", startsOn: "2026-10-01", endsOn: "2026-12-18" },
      ],
      holidays: [],
    });
    await openCard("2026-11-24T08:00:00Z");
    expect(screen.getByText("Weekend term has no teaching day.")).toBeInTheDocument();
    expect(screen.getByText(/The first week of the year has only holidays/)).toBeInTheDocument();
    expect(screen.getAllByText("Started").length).toBeGreaterThan(0);
  });
});
