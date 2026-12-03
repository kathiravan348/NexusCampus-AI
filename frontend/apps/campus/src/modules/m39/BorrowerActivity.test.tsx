import { LIBRARY_HOLD, LIBRARY_LOAN, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  it("lets a borrower cancel their own ready hold after confirming", async () => {
    renderActivity(TENANT.riverside, "teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel hold" }));
    expect(screen.getByText("Leave the queue for this book?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, continue" }));
    const hold = () => mockDb.libraryHolds.find((row) => row.id === LIBRARY_HOLD.rvReady)!;
    await waitFor(() => expect(hold().status).toBe("cancelled"));
    expect(screen.queryByRole("button", { name: "Renew" })).not.toBeInTheDocument();
  });

  it("lets a learner renew their own active loan", async () => {
    const returned = mockDb.libraryLoans.find((row) => row.id === LIBRARY_LOAN.nbReturned)!;
    mockDb.libraryLoans.push({
      ...returned,
      id: "lln-nb-jordan-renew",
      status: "active",
      returnedAt: null,
      dueOn: "2026-12-20",
    });
    renderActivity(TENANT.northbridge, "learner");
    fireEvent.click(await screen.findByRole("button", { name: "Renew" }));
    const loan = () => mockDb.libraryLoans.find((row) => row.id === "lln-nb-jordan-renew")!;
    await waitFor(() => expect(loan().renewals).toBe(1));
    expect(loan().dueOn > "2026-12-20").toBe(true);
  });
  it("gives a guardian no write buttons on their child's current loan", async () => {
    const returned = mockDb.libraryLoans.find((row) => row.id === LIBRARY_LOAN.rvReturned)!;
    mockDb.libraryLoans.push({
      ...returned,
      id: "lln-rv-mia-current",
      status: "active",
      returnedAt: null,
      dueOn: "2026-12-20",
    });
    renderActivity(TENANT.riverside, "guardian");
    expect(await screen.findByText("On loan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renew" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel hold" })).not.toBeInTheDocument();
  });
});
