import type { AcademicCalendar } from "@nexus/contracts";
import { CALENDAR, TENANT, mockDb } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { persona, renderApp } from "../test/renderApp";
import { MODULES } from "./modules";

const OLD = "clg-old-year";

/** Riverside School gets a class of a finished year with the same name as one of today. */
beforeEach(() => {
  const running = mockDb.calendars.find((row) => row.id === CALENDAR.riversideSchool)!;
  (mockDb.calendars as AcademicCalendar[]).push({
    ...running,
    id: "cal-old",
    academicYear: "2019-20",
    startsOn: "2019-09-01",
    endsOn: "2020-07-21",
    periods: [],
    holidays: [],
  });
  const now = mockDb.classGroups.find((row) => row.academicYearId === running.id)!;
  mockDb.classGroups.push({ ...now, id: OLD, code: "OLD-1", academicYearId: "cal-old" });
});

const options = (field: HTMLElement) =>
  within(field)
    .getAllByRole("option")
    .map((option) => (option as HTMLOptionElement).value);

function open(path: string) {
  return renderApp(path, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
}

describe("class field", () => {
  it("offers the classes of this year; another year is one choice away and clears the class", async () => {
    open("/attendance");
    const field = await screen.findByLabelText("Class group");
    const year = await screen.findByLabelText("Academic year");
    expect(
      within(year)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["This year", "2019-20"]);
    expect(options(field)).not.toContain(OLD);
    const today = options(field).find((id) => id !== "")!;
    fireEvent.change(field, { target: { value: today } });
    await waitFor(() => expect(screen.getByLabelText("Class group")).toHaveValue(today));

    fireEvent.change(screen.getByLabelText("Academic year"), { target: { value: "2019-20" } });
    await waitFor(() => expect(screen.getByLabelText("Class group")).toHaveValue(""));
    expect(options(screen.getByLabelText("Class group")).filter(Boolean)).toEqual([OLD]);
  });

  it("opens the year of a class that a link names", async () => {
    open(`/attendance?group=${OLD}`);
    await waitFor(() => expect(screen.getByLabelText("Academic year")).toHaveValue("2019-20"));
    expect(screen.getByLabelText("Class group")).toHaveValue(OLD);
  });

  it("counts the lessons of a teacher for one year at a time", async () => {
    const asked: (string | null)[] = [];
    server.events.on("request:start", ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/teacher-load"))
        asked.push(url.searchParams.get("academicYearId"));
    });
    open("/timetable");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Teacher load" }));
    fireEvent.change(await screen.findByLabelText("Academic year"), {
      target: { value: "2019-20" },
    });
    await waitFor(() => expect(asked).toContain("cal-old"));
    server.events.removeAllListeners();
  });

  it.each(["/timetable", "/gradebook", "/report-cards", "/teaching/curriculum"])(
    "starts with this year on %s",
    async (path) => {
      open(path);
      if (path.endsWith("curriculum")) {
        const tab = await screen.findByRole("tab", { name: "Syllabus & coverage" });
        fireEvent.mouseDown(tab);
        fireEvent.click(tab);
      }
      const year = await screen.findByLabelText("Academic year");
      expect(year).toHaveDisplayValue("This year");
      expect(options(screen.getByLabelText("Class group"))).not.toContain(OLD);
    },
  );
});
