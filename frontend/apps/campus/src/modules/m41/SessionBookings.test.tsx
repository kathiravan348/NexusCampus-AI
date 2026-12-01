import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SessionBookings } from "./SessionBookings";

describe("SessionBookings", () => {
  it("shows a no-show that used a pack session and the booked count", async () => {
    const missed = mockDb.sessionBookings.find((row) => row.status === "no_show")!;
    const session = mockDb.classSessions.find((row) => row.id === missed.sessionId)!;
    signInAs(persona(TENANT.harmony, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SessionBookings session={session} title="Piano lesson" />
      </AppProviders>,
    );
    expect(await screen.findByRole("heading", { name: "Piano lesson" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Bookings" });
    expect(within(list).getByText("No-show")).toBeInTheDocument();
    expect(within(list).getByText("Uses a session from the pack")).toBeInTheDocument();
    expect(within(list).queryByText("Make-up for an earlier booking")).not.toBeInTheDocument();
    expect(screen.getByText("1 of 4 places booked")).toBeInTheDocument();
  });
});
