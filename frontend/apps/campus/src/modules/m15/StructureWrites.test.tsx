import { InstitutionTypeSchema, StructureInputSchema, SubjectKindSchema } from "@nexus/contracts";
import { INSTITUTION, PROGRAM, TENANT, YEAR_LEVEL, mockDb } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
import { STRUCTURE_TEMPLATES } from "./templates";

function open(role: "admin" | "teacher" = "admin") {
  renderApp("/academics/structure", { as: persona(TENANT.riverside, role), modules: MODULES });
}

async function openDialog(button: string, title = button) {
  fireEvent.click(await screen.findByRole("button", { name: button }));
  return within(await screen.findByRole("dialog", { name: title }));
}

async function openSubjects() {
  const tab = await screen.findByRole("tab", { name: "Subjects" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const levelsOf = (programId: string) =>
  mockDb.yearLevels
    .filter((row) => row.programId === programId)
    .sort((a, b) => a.order - b.order)
    .map((row) => row.code);

describe("changing the academic structure (M15, NEX-789)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("adds a program with year levels in the chosen order", async () => {
    open();
    const dialog = await openDialog("Add program");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect((await dialog.findAllByText("This field is required")).length).toBe(2);

    type(dialog.getByRole("textbox", { name: /^Name/ }), "Sixth form");
    type(dialog.getByRole("textbox", { name: /^Code/ }), "SIXTH");
    type(dialog.getByRole("spinbutton", { name: /^Duration in years/ }), "2");
    fireEvent.click(dialog.getByRole("button", { name: "Add year level" }));
    fireEvent.click(dialog.getByRole("button", { name: "Add year level" }));
    dialog
      .getAllByRole("textbox", { name: /^Name/ })
      .slice(1)
      .forEach((field, i) => type(field, `Year ${13 - i}`));
    const codes = () => dialog.getAllByRole("textbox", { name: /^Code/ }).slice(1);
    codes().forEach((field) => type(field, "Y13"));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText("This code is used twice.")).toBeInTheDocument();
    type(codes()[1]!, "Y12");
    fireEvent.click(dialog.getByRole("button", { name: "Move year level 2 up" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Sixth form")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const saved = mockDb.programs.find((row) => row.code === "SIXTH")!;
    expect(saved).toMatchObject({ durationYears: 2, active: true, tenantId: TENANT.riverside });
    expect(levelsOf(saved.id)).toEqual(["Y12", "Y13"]);
  });

  it("edits a program, and keeps a year level that is in use", async () => {
    open();
    const before = levelsOf(PROGRAM.riverside);
    const dialog = await openDialog("Edit Years 5 to 10", "Edit program");
    fireEvent.click(dialog.getByRole("button", { name: "Remove year level 1" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(/cannot be removed/);
    expect(levelsOf(PROGRAM.riverside)).toEqual(before);
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

    const again = await openDialog("Edit Years 5 to 10", "Edit program");
    fireEvent.click(again.getByRole("checkbox", { name: /In use/ }));
    fireEvent.click(again.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Inactive")).toBeInTheDocument();
    expect(levelsOf(PROGRAM.riverside)).toEqual(before);
  });

  it("does not remove a year level that somebody else added meanwhile", async () => {
    open();
    const dialog = await openDialog("Edit Years 5 to 10", "Edit program");
    const level = mockDb.yearLevels.find((row) => row.id === YEAR_LEVEL.rvYearFive)!;
    mockDb.yearLevels = [...mockDb.yearLevels, { ...level, id: "yrl-x", code: "Y11", order: 99 }];
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(/Somebody changed the year levels/);
    expect(levelsOf(PROGRAM.riverside)).toContain("Y11");
  });

  it("adds and edits a subject, and refuses a code that is taken", async () => {
    open();
    await openSubjects();
    const dialog = await openDialog("Add subject");
    type(dialog.getByRole("textbox", { name: /^Name/ }), "Drama");
    const taken = mockDb.subjects.find((row) => row.tenantId === TENANT.riverside)!;
    type(dialog.getByRole("textbox", { name: /^Code/ }), taken.code.toLowerCase());
    type(dialog.getByRole("spinbutton", { name: /^Credits/ }), "1.25");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("Enter a number from 0 to 60, in steps of 0.5."),
    ).toBeInTheDocument();
    type(dialog.getByRole("spinbutton", { name: /^Credits/ }), "1.5");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("This code already exists in the institution."),
    ).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Code/ }), "DRA");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    const edit = await openDialog("Edit Drama", "Edit subject");
    type(edit.getByRole("textbox", { name: /^Name/ }), "Drama and film");
    fireEvent.click(edit.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Edit Drama and film" })).toBeInTheDocument();
    expect(mockDb.subjects.filter((row) => row.code === "DRA")).toHaveLength(1);
  });

  it("adds a starter template without what is already there", async () => {
    // The template's code is compared without regard to capital letters.
    mockDb.subjects = mockDb.subjects.map((row) =>
      row.tenantId === TENANT.riverside && row.code === "MATH" ? { ...row, code: "math" } : row,
    );
    open();
    const dialog = await openDialog("Use a starter template");
    expect(dialog.getByRole("checkbox", { name: "Mathematics (MATH)" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("checkbox", { name: "Early years (EY)" }));
    fireEvent.click(dialog.getByRole("button", { name: /^Add \d+ items$/ }));

    expect(await screen.findByText("Senior secondary school")).toBeInTheDocument();
    const codes = mockDb.programs
      .filter((row) => row.institutionId === INSTITUTION.riversideSchool)
      .map((row) => row.code);
    expect(codes).toEqual(expect.arrayContaining(["PRI", "MID", "SEC", "SRS"]));
    expect(codes).not.toContain("EY");
    const primary = mockDb.programs.find((row) => row.code === "PRI")!;
    expect(levelsOf(primary.id)).toEqual(["G1", "G2", "G3", "G4", "G5"]);
    expect(
      mockDb.subjects.filter(
        (row) => row.institutionId === primary.institutionId && row.code.toLowerCase() === "math",
      ),
    ).toHaveLength(1);
  });

  it("shows no change buttons to a reader, and disables them offline", async () => {
    open("teacher");
    expect(await screen.findByText("Years 5 to 10")).toBeInTheDocument();
    for (const name of ["Add program", "Use a starter template", "Edit Years 5 to 10"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    await openSubjects();
    expect(screen.queryByRole("button", { name: "Add subject" })).not.toBeInTheDocument();
  });

  it("needs a connection", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    open();
    const dialog = await openDialog("Add program");
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit Years 5 to 10" })).toBeDisabled();
  });

  it.each(InstitutionTypeSchema.options)("has a valid starter template for %s", (kind) => {
    const template = STRUCTURE_TEMPLATES[kind];
    if (template === null) return expect(kind).toBe("grp");
    const named = <T extends { code: string }>({ code }: T) => ({ code, name: code });
    const input = {
      institutionId: "ins-x",
      programs: template.programs.map((row) => ({
        ...named(row),
        kind: row.kind,
        durationYears: row.durationYears,
        levels: row.levels.map(named),
      })),
      subjects: template.subjects.map((row) => ({
        ...named(row),
        kind: SubjectKindSchema.parse(row.kind),
        credits: null,
      })),
    };
    expect(StructureInputSchema.parse(input)).toEqual(input);
  });
});
