import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { BorrowerActivity } from "./BorrowerActivity";

function renderActivity(tenant: string, role: string) {
  signInAs(persona(tenant, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <BorrowerActivity />
    </AppProviders>,
  );
}

describe("BorrowerActivity", () => {
  it("shows a staff borrower their own returned loan, ready hold and waived fine", async () => {
    renderActivity(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "You" })).toBeInTheDocument();
    expect(await screen.findByText("Returned")).toBeInTheDocument();
    expect(screen.getByText("Ready to collect")).toBeInTheDocument();
    expect(screen.getByText(/^Collect by /)).toBeInTheDocument();
    expect(screen.getByText("Waived")).toBeInTheDocument();
    expect(screen.getByText("Damaged item")).toBeInTheDocument();
  });

  it("shows circulation staff only their own rows here", async () => {
    renderActivity(TENANT.northbridge, "admin");
    expect(
      await screen.findByText("Nothing borrowed, reserved or suggested yet."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Overdue")).not.toBeInTheDocument();
  });
});
