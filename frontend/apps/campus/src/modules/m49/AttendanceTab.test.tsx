import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/time";

describe("AttendanceTab (M49)", () => {
  it("renders overnight shift, worked hours and minutes, and manual clock event without manualReason", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });

    const picker = await screen.findByLabelText<HTMLSelectElement>("Staff member");
    await waitFor(
      () => {
        expect(picker.options.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );
    fireEvent.change(picker, { target: { value: picker.options[1]!.value } });

    expect(await screen.findByText("Night shift")).toBeInTheDocument();
    expect(screen.getByText(/22:00–06:00 · Break: 30 min/)).toBeInTheDocument();

    const daysList = await screen.findByRole("list", { name: "Daily attendance" });
    expect(within(daysList).getByText("Worked: 7 h 30 min")).toBeInTheDocument();

    const eventsList = await screen.findByRole("list", { name: "Clock events" });
    expect(within(eventsList).getByText("Manual")).toBeInTheDocument();
    expect(within(eventsList).getByText("Not checked")).toBeInTheDocument();
    expect(within(eventsList).getByText(/^Recorded by /)).toBeInTheDocument();
    // manualReason must never appear in the list
    expect(screen.queryByText(/missed clock-out/i)).not.toBeInTheDocument();
  });

  it("orders attendance days newest first and shows late minutes when late", async () => {
    const existing = mockDb.staffAttendanceDays.find((d) => d.tenantId === TENANT.riverside)!;
    mockDb.staffAttendanceDays.push({
      ...existing,
      date: "2026-10-08",
      status: "late",
      workedMinutes: 435,
      lateMinutes: 15,
    });

    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });

    const daysList = await screen.findByRole("list", { name: "Daily attendance" });
    const rows = within(daysList).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Late")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("15 min late")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Worked: 7 h 15 min")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Present")).toBeInTheDocument();
  });
});
