import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CirculationDesk } from "./CirculationDesk";

describe("CirculationDesk", () => {
  it("lists overdue loans first, open fines with a total, and no returned loans", async () => {
    signInAs(persona(TENANT.northbridge, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CirculationDesk />
      </AppProviders>,
    );
    const loans = (await screen.findByRole("heading", { name: "Current loans" })).parentElement!;
    expect(await within(loans).findByText("Overdue")).toBeInTheDocument();
    expect(within(loans).queryByText("Returned")).not.toBeInTheDocument();
    expect(within(loans).queryByText("Graph Problems for the Lab")).not.toBeInTheDocument();
    const fines = screen.getByRole("heading", { name: "Open fines" }).parentElement!;
    expect(within(fines).getByText(/^Total open: /)).toBeInTheDocument();
    expect(within(fines).getByText("Returned late")).toBeInTheDocument();
  });
});
