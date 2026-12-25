import type { AcademicCalendar } from "@nexus/contracts";
import { CLASS_GROUP, INSTITUTION, mockDb, PROGRAM, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const open = (role: "admin" | "teacher" = "admin") =>
  renderApp("/academics/structure", { as: persona(TENANT.riverside, role), modules: MODULES });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const groupOf = (id: string) => mockDb.classGroups.find((row) => row.id === id)!;

async function dialogOf(button: HTMLElement, name: string | RegExp) {
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return within(await screen.findByRole("dialog", { name }));
}
async function openSubjects() {
  open();
  fireEvent.mouseDown(await screen.findByRole("tab", { name: /Subjects/ }));
}

describe("class groups, their subjects and teachers (M15, NEX-791)", () => {
  beforeEach(() => {
    // This test brings its own next year instead of the demo one.
    mockDb.calendars = mockDb.calendars.filter((row) => !row.id.startsWith("cal-next"));
    (mockDb.calendars as AcademicCalendar[]).push({
      id: "cal-rv-2027",
      tenantId: TENANT.riverside,
      institutionId: INSTITUTION.riversideSchool,
      academicYear: "2027-28",
      startsOn: "2027-09-01",
      endsOn: "2028-07-21",
      periods: [],
      holidays: [],
      displayCalendar: "gregory",
    });
  });

  it("changes a class group and its homeroom teacher", async () => {
    open();
    const dialog = await dialogOf(
      await screen.findByRole("button", { name: "Edit Year 5 South Section" }),
      "Edit class group",
    );
    const teacher = dialog.getByRole("combobox", { name: /^Homeroom teacher/ });
    await waitFor(() =>
      expect(within(teacher).getByRole("option", { name: "Helen Carter" })).toBeInTheDocument(),
    );
    expect(within(teacher).getByRole("option", { selected: true })).toHaveTextContent("Amira Shah");
    type(
      teacher,
      within(teacher).getByRole<HTMLOptionElement>("option", { name: "Helen Carter" }).value,
    );
    type(dialog.getByRole("textbox", { name: /^Name/ }), "Five Blue");
    type(dialog.getByRole("textbox", { name: /^Code/ }), "Y7");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText(/already exists/)).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Code/ }), "Y5B");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Five Blue")).toBeInTheDocument();
    const saved = groupOf(CLASS_GROUP.rvSouthYearFive);
    expect([saved.code, saved.programId, saved.capacity]).toEqual(["Y5B", PROGRAM.riverside, 28]);
  });

  it("copies the class groups of a year into the next one", async () => {
    open();
    const dialog = await dialogOf(
      await screen.findByRole("button", { name: "Copy to another year" }),
      "Copy to another year",
    );
    await waitFor(() =>
      expect(dialog.getByRole("combobox", { name: "To year" })).toHaveValue("cal-rv-2027"),
    );
    fireEvent.click(await dialog.findByRole("checkbox", { name: /Year 10 North/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Copy 3 class groups" }));
    expect(await screen.findByText("Class groups copied")).toBeInTheDocument();
    const copies = mockDb.classGroups.filter((row) => row.academicYearId === "cal-rv-2027");
    expect(copies.map((row) => row.code).sort()).toEqual(["Y5", "Y7", "Y9"]);
    type(await screen.findByRole("combobox", { name: "Academic year" }), "cal-rv-2027");
    await waitFor(() => expect(screen.getAllByText("Year 5 South Section")).toHaveLength(1));
    expect(screen.queryByText("Year 10 North Section")).not.toBeInTheDocument();
  });

  it("gives a class its subjects with teachers", async () => {
    await openSubjects();
    const dialog = await dialogOf(
      await screen.findByRole("button", { name: "Add subjects to a class" }),
      "Add subjects to a class",
    );
    type(dialog.getByRole("combobox", { name: /^Class group/ }), CLASS_GROUP.rvSouthYearFive);
    fireEvent.click(await dialog.findByRole("checkbox", { name: "History (HIST)" }));
    expect(dialog.queryByRole("checkbox", { name: /English/ })).not.toBeInTheDocument();
    const weekly = dialog.getByRole("spinbutton", { name: "History: periods a week" });
    type(weekly, "99");
    fireEvent.click(dialog.getByRole("button", { name: "Add 1 subject" }));
    expect(await dialog.findByText("Enter a whole number from 0 to 60.")).toBeInTheDocument();
    type(weekly, "3");
    const teacher = dialog.getByRole("combobox", { name: "Teacher of History" });
    const tom = await within(teacher).findByRole<HTMLOptionElement>("option", {
      name: "Thomas Walsh · 8 periods / week",
    });
    type(teacher, tom.value);
    fireEvent.click(dialog.getByRole("button", { name: "Add 1 subject" }));
    await waitFor(() =>
      expect(
        mockDb.subjectOfferings.filter((row) => row.classGroupId === CLASS_GROUP.rvSouthYearFive),
      ).toHaveLength(3),
    );
    type(screen.getByRole("combobox", { name: "Class group" }), CLASS_GROUP.rvSouthYearFive);
    expect(await screen.findByText("Thomas Walsh")).toBeInTheDocument();
  });

  it("changes a subject of a class, and keeps one that is in use", async () => {
    await openSubjects();
    const name = "Mathematics, Year 5 South Section";
    const dialog = await dialogOf(
      await screen.findByRole("button", { name: `Edit ${name}` }),
      `Edit ${name}`,
    );
    fireEvent.click(await dialog.findByRole("checkbox", { name: /Amira Shah/ }));
    type(dialog.getByRole("combobox", { name: "Part of the year" }), "per-rv-aut");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No teacher yet")).toBeInTheDocument();
    expect(screen.getByText("Autumn term")).toBeInTheDocument();

    const used = "English, Year 5 South Section";
    const remove = await dialogOf(
      screen.getByRole("button", { name: `Remove ${used}` }),
      `Remove ${used}`,
    );
    fireEvent.click(remove.getByRole("button", { name: "Remove" }));
    expect(await remove.findByText(/so it stays/)).toBeInTheDocument();
  });

  it("shows a teacher no controls and no teacher names", async () => {
    open("teacher");
    expect(await screen.findByText("Year 5 South Section")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Subjects/ }));
    expect((await screen.findAllByText("Year 5 South Section (Y5)")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Amira Shah")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add subjects to a class" })).toBeNull();
  });
});
