import { mockDb, STAFF_EMPLOYMENT, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const open = () =>
  renderApp("/people/hr", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const recordOf = (id: string) => mockDb.staffEmployments.find((row) => row.id === id)!;

/** Tom's record is taken away, so he is staff without one. */
function withoutTom() {
  const index = mockDb.staffEmployments.findIndex((row) => row.id === STAFF_EMPLOYMENT.rvTom);
  return mockDb.staffEmployments.splice(index, 1)[0]!;
}

async function dialogOf(button: HTMLElement, name: RegExp | string) {
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return within(await screen.findByRole("dialog", { name }));
}

async function rowOf(text: RegExp | string) {
  return within((await screen.findByText(text)).closest("li")!);
}

describe("staff records and positions (M47, NEX-790)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("adds a record for a staff member who has none", async () => {
    const tom = withoutTom();
    open();
    expect(await screen.findByText("1 staff member has no staff record yet.")).toBeInTheDocument();
    const dialog = await dialogOf(
      screen.getByRole("button", { name: "Add staff record" }),
      "Add staff record",
    );
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(dialog.getAllByText("This field is required")).toHaveLength(3);

    type(dialog.getByRole("combobox", { name: /^Staff member/ }), tom.staffProfileId);
    type(dialog.getByRole("textbox", { name: /^Employee number/ }), "rv-003");
    type(dialog.getByLabelText(/^Start date/), "2026-09-01");
    type(dialog.getByLabelText(/^Contract end date/), "2026-08-01");
    type(dialog.getByRole("combobox", { name: /^Position/ }), tom.positionId!);
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("End date cannot be before the start date."),
    ).toBeInTheDocument();
    type(dialog.getByLabelText(/^Contract end date/), "");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText("This employee number is already in use.")).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Employee number/ }), "rv-050");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Staff record saved.")).toHaveAttribute("role", "status");
    expect(await screen.findByText(/Employee RV-050/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText(/has no staff record yet/)).not.toBeInTheDocument(),
    );
  });

  it("changes a record and moves the person to another campus", async () => {
    open();
    const row = await rowOf("Thomas Walsh");
    const dialog = await dialogOf(row.getByRole("button", { name: "Edit" }), /Thomas Walsh/);
    const campus = dialog.getByRole("combobox", { name: /^Campus/ });
    await waitFor(() => expect(within(campus).getAllByRole("option").length).toBeGreaterThan(1));
    type(campus, "");
    type(dialog.getByRole("combobox", { name: /^Employment type/ }), "part_time");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Staff record saved.")).toBeInTheDocument();
    const record = recordOf(STAFF_EMPLOYMENT.rvTom);
    expect(record.employmentType).toBe("part_time");
    expect(mockDb.roleProfiles.find((p) => p.id === record.staffProfileId)?.campusId).toBeNull();
  });

  it("refuses a manager who reports to this person", async () => {
    open();
    const row = await rowOf("Helen Carter");
    const dialog = await dialogOf(row.getByRole("button", { name: "Edit" }), /Helen Carter/);
    type(
      dialog.getByRole("combobox", { name: /^Line manager/ }),
      recordOf(STAFF_EMPLOYMENT.rvTom).staffProfileId,
    );
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText(/does not report to this person/)).toBeInTheDocument();
  });

  it("adds a position, and keeps its headcount above the people in it", async () => {
    open();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Positions" }));
    const dialog = await dialogOf(
      await screen.findByRole("button", { name: "Add position" }),
      "Add position",
    );
    type(dialog.getByRole("textbox", { name: /^Title/ }), "Librarian");
    type(dialog.getByRole("textbox", { name: /^Department/ }), "Library");
    type(dialog.getByRole("textbox", { name: /^Code/ }), "rv-tch");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(
      await dialog.findByText("This code already exists in the institution."),
    ).toBeInTheDocument();
    type(dialog.getByRole("textbox", { name: /^Code/ }), "RV-LIB");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Librarian")).toBeInTheDocument();
    expect((await rowOf("Librarian")).getByText("0 of 1 filled")).toBeInTheDocument();

    const row = await rowOf("Subject Teacher");
    const edit = await dialogOf(row.getByRole("button", { name: "Edit" }), "Edit position");
    type(edit.getByRole("spinbutton", { name: /^Headcount/ }), "1");
    fireEvent.click(edit.getByRole("button", { name: "Save" }));
    expect(await edit.findByText("More people already hold this position.")).toBeInTheDocument();
  });

  it("disables the controls offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    open();
    const add = await screen.findByRole("button", { name: "Add staff record" });
    await waitFor(() => expect(add).toBeEnabled());
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(add).toBeDisabled();
  });

  it("shows a reader no controls", async () => {
    mockDb.roles.forEach((role, i) => {
      mockDb.roles[i] = {
        ...role,
        permissions: role.permissions.filter((code) => code !== "m47.staff.manage"),
      };
    });
    open();
    expect(await screen.findByText("Thomas Walsh")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add staff record" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("finds staff by name, number and status, and lists those who left last", async () => {
    Object.assign(recordOf(STAFF_EMPLOYMENT.rvAmira), {
      status: "left",
      leftReason: "resigned",
      endDate: "2026-11-30",
      probationEndsOn: null,
    });
    open();
    const list = await screen.findByRole("list", { name: "Staff employment records" });
    await within(list).findByText("Thomas Walsh");
    const names = () =>
      within(screen.getByRole("list", { name: "Staff employment records" }))
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent);
    const everyone = names();
    const status = screen.getByRole("combobox", { name: "Status" });
    type(status, "left");
    expect(names()).toEqual([everyone.at(-1)]);
    type(status, "");
    const search = screen.getByRole("searchbox", { name: "Search by name or employee number" });
    type(search, "walsh");
    expect(names()).toEqual(["Thomas Walsh"]);
    type(search, recordOf(STAFF_EMPLOYMENT.rvTom).employeeNumber.toLowerCase());
    expect(names()).toEqual(["Thomas Walsh"]);
    type(search, "nobody");
    expect(screen.getByText("No staff match")).toBeInTheDocument();
  });
});
