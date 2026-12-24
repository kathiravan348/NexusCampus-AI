import type { AcademicCalendar } from "@nexus/contracts";
import { INSTITUTION, mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const SCHOOL = INSTITUTION.riversideSchool;
const open = () =>
  renderApp("/setup", { as: persona(TENANT.riverside, "admin"), modules: MODULES });

describe("going live (M01, NEX-792)", () => {
  it("shows since when an institution is live", async () => {
    open();
    expect(await screen.findByText(/^Live since /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Go live" })).not.toBeInTheDocument();
  });

  it("lists what is ready and goes live after a confirmation", async () => {
    mockDb.liveAt[SCHOOL] = null;
    open();
    expect(await screen.findByText("This institution is in setup")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go live" }));
    const dialog = within(await screen.findByRole("dialog", { name: /^Go live with/ }));
    expect(dialog.getByText(/You cannot go back to setup/)).toBeInTheDocument();
    expect(mockDb.liveAt[SCHOOL]).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Go live" }));
    expect(await screen.findByText(/^Live since /)).toBeInTheDocument();
    expect(mockDb.liveAt[SCHOOL]).not.toBeNull();
  });

  it("does not offer it while a required part is missing", async () => {
    mockDb.liveAt[SCHOOL] = null;
    mockDb.subjects = mockDb.subjects.filter((row) => row.institutionId !== SCHOOL);
    const calendars = mockDb.calendars as AcademicCalendar[];
    calendars.splice(0, calendars.length, ...calendars.filter((c) => c.institutionId !== SCHOOL));
    open();
    expect(await screen.findByText("Needed")).toBeInTheDocument();
    expect(screen.getByText("Advised")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/academics/structure",
    );
    expect(screen.getByRole("button", { name: "Go live" })).toBeDisabled();
  });
});
