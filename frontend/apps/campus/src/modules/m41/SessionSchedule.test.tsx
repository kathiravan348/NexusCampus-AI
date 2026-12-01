import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { dayIn, SessionSchedule } from "./SessionSchedule";

describe("SessionSchedule", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("splits sessions at today in the institution's time zone", async () => {
    vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
    signInAs(persona(TENANT.harmony, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SessionSchedule />
      </AppProviders>,
    );
    const upcoming = await screen.findByRole("list", { name: "Class sessions" });
    expect(within(upcoming).getByText("Cancelled")).toBeInTheDocument();
    expect(within(upcoming).queryByText("Make-up")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Past" }));
    expect(await screen.findByText("Make-up")).toBeInTheDocument();
    const past = screen.getByRole("list", { name: "Class sessions" });
    expect(within(past).getAllByRole("listitem")).toHaveLength(3);
    expect(within(past).getAllByText(/^Teacher: .* · \d+ places?$/)).toHaveLength(3);
  });

  it("reads the calendar day in the given time zone", () => {
    const instant = new Date("2026-11-30T20:00:00Z");
    expect(dayIn("Asia/Singapore", instant)).toBe("2026-12-01");
    expect(dayIn("America/New_York", instant)).toBe("2026-11-30");
  });
});
