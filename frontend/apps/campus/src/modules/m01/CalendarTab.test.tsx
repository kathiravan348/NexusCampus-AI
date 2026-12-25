import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

function openCalendarTab() {
  const tab = screen.getByRole("tab", { name: "Calendar" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-24T08:00:00Z"));
});
afterEach(() => vi.useRealTimers());

async function openCalendar() {
  renderApp("/setup", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  await screen.findByRole("heading", { level: 1, name: "Institution setup" });
  openCalendarTab();
}

describe("CalendarTab", () => {
  it("shows a field error for overlapping periods and saves valid holiday edits", async () => {
    renderApp("/setup", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await screen.findByRole("heading", { level: 1, name: "Institution setup" });
    openCalendarTab();

    expect(await screen.findByDisplayValue("Autumn term")).toBeInTheDocument();

    const endInputs = screen.getAllByLabelText(/Ends on/);
    // Make Autumn term end after Spring term begins (2027-01-05)
    fireEvent.change(endInputs[0]!, { target: { value: "2027-01-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/Period overlaps "Autumn term"/)).toBeInTheDocument();

    // Restore valid end date, add a holiday, and save
    fireEvent.change(endInputs[0]!, { target: { value: "2026-12-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Add holiday" }));
    const holidayNames = screen.getAllByLabelText(/Holiday name/);
    fireEvent.change(holidayNames[holidayNames.length - 1]!, {
      target: { value: "Founders Day" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Academic calendar saved.")).toBeInTheDocument();
  });

  it("creates the first academic year of an empty institution", async () => {
    const calendars = mockDb.calendars as unknown[];
    calendars.length = 0;
    await openCalendar();
    fireEvent.click(await screen.findByRole("button", { name: "Create the first academic year" }));
    const dialog = await screen.findByRole("dialog", { name: "Create the first academic year" });
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
    const fill = (label: RegExp, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    fill(/Academic year/, "2026-27");
    fill(/^Year starts/, "2026-09-01");
    fill(/^Year ends/, "2027-07-21");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create academic year" }));
    expect(await screen.findByRole("heading", { name: "First teaching day" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("2027-07-21")).toBeInTheDocument();
  });

  it("copies last year's terms, shows the new year and refuses a repeated name", async () => {
    // The demo already has a next year; here it is still to be made.
    mockDb.calendars = mockDb.calendars.filter((row) => !row.id.startsWith("cal-next"));
    await openCalendar();
    fireEvent.click(await screen.findByRole("button", { name: "New academic year" }));
    const dialog = await screen.findByRole("dialog", { name: "New academic year" });
    expect(within(dialog).getByDisplayValue("2027-28")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Copy the terms of 2026-27/)).toBeChecked();
    const name = within(dialog).getByLabelText(/Academic year/);
    fireEvent.change(name, { target: { value: "2026-27" } });
    const submit = within(dialog).getByRole("button", { name: "Create academic year" });
    fireEvent.click(submit);
    expect(await within(dialog).findByText(/already has an academic year/)).toBeInTheDocument();
    fireEvent.change(name, { target: { value: "2027-28" } });
    fireEvent.click(submit);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(await screen.findByDisplayValue("2028-07-21")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Autumn term")).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Academic year shown") as HTMLSelectElement).selectedOptions[0]?.text,
    ).toBe("2027-28");
  });
});
