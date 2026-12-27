import { LIBRARY_COPY, LIBRARY_HOLD, LIBRARY_LOAN, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CirculationDesk } from "./CirculationDesk";
import { institutionDay } from "./IssueLoanForm";

function renderDesk(tenant: string = TENANT.riverside) {
  signInAs(persona(tenant, "admin"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CirculationDesk />
    </AppProviders>,
  );
}

const enrolledRiverside = () =>
  mockDb.learners.find((row) => row.tenantId === TENANT.riverside && row.status === "enrolled")!;
const loansOf = (copyId: string) => mockDb.libraryLoans.filter((row) => row.copyId === copyId);

async function chooseCopyAndBorrower() {
  const copy = await screen.findByLabelText("Copy");
  await waitFor(() =>
    expect(
      within(copy)
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toContain(LIBRARY_COPY.rvAvailable),
  );
  fireEvent.change(copy, { target: { value: LIBRARY_COPY.rvAvailable } });
  const borrower = screen.getByLabelText("Borrower");
  const learner = enrolledRiverside();
  await waitFor(() =>
    expect(
      within(borrower)
        .getAllByRole("option")
        .map((o) => o.getAttribute("value")),
    ).toContain(learner.id),
  );
  fireEvent.change(borrower, { target: { value: learner.id } });
  return learner.roleProfileId;
}

describe("CirculationDesk", () => {
  it("lists overdue loans first, open fines with a total, and no returned loans", async () => {
    renderDesk(TENANT.northbridge);
    const loans = (await screen.findByRole("heading", { name: "Current loans" })).parentElement!;
    expect(await within(loans).findByText("Overdue")).toBeInTheDocument();
    expect(within(loans).queryByText("Returned")).not.toBeInTheDocument();
    expect(within(loans).queryByText("Graph Problems for the Lab")).not.toBeInTheDocument();
    const fines = screen.getByRole("heading", { name: "Open fines" }).parentElement!;
    expect(within(fines).getByText(/^Total open: /)).toBeInTheDocument();
    expect(within(fines).getByText("Returned late")).toBeInTheDocument();
    expect(within(loans).queryByRole("button", { name: "Renew" })).not.toBeInTheDocument();
    expect(within(loans).getAllByRole("button", { name: "Return" }).length).toBeGreaterThan(0);
  });

  it("issues a shelf copy to an enrolled learner and takes it off the copy picker", async () => {
    renderDesk();
    const profile = await chooseCopyAndBorrower();
    fireEvent.click(screen.getByRole("button", { name: "Issue copy" }));
    expect(await screen.findByText("The copy is issued.")).toBeInTheDocument();
    const issued = loansOf(LIBRARY_COPY.rvAvailable).filter((row) => row.status === "active");
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({
      borrowerProfileId: profile,
      dueOn: institutionDay("Europe/London", 14),
    });
    await waitFor(() =>
      expect(
        within(screen.getByLabelText("Copy"))
          .getAllByRole("option")
          .map((o) => o.getAttribute("value")),
      ).not.toContain(LIBRARY_COPY.rvAvailable),
    );
  });

  it("refuses an empty pick and a due date past 120 days without sending", async () => {
    renderDesk();
    fireEvent.click(await screen.findByRole("button", { name: "Issue copy" }));
    expect(await screen.findByText("Choose a copy and a borrower.")).toBeInTheDocument();
    await chooseCopyAndBorrower();
    fireEvent.change(screen.getByLabelText("Due date"), {
      target: { value: institutionDay("Europe/London", 121) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Issue copy" }));
    expect(
      await screen.findByText("Choose a due date from today up to 120 days ahead."),
    ).toBeInTheDocument();
    expect(loansOf(LIBRARY_COPY.rvAvailable).filter((row) => row.status === "active")).toHaveLength(
      0,
    );
  });

  it("returns a loan after confirming and shows the fixed text when a renewal is refused", async () => {
    renderDesk();
    const loans = (await screen.findByRole("heading", { name: "Current loans" })).parentElement!;
    fireEvent.click(await within(loans).findByRole("button", { name: "Renew" }));
    expect(
      await within(loans).findByText("No more renewals, or someone is waiting for this book."),
    ).toBeInTheDocument();
    fireEvent.click(within(loans).getByRole("button", { name: "Return" }));
    expect(within(loans).getByText("Take this copy back now?")).toBeInTheDocument();
    fireEvent.click(within(loans).getByRole("button", { name: "Yes, continue" }));
    const rvActive = () => mockDb.libraryLoans.find((row) => row.id === LIBRARY_LOAN.rvActive)!;
    await waitFor(() => expect(rvActive().status).toBe("returned"));
    const next = mockDb.libraryHolds.find((row) => row.id === LIBRARY_HOLD.rvWaiting)!;
    expect(next.status).toBe("ready");
    await waitFor(() =>
      expect(within(loans).queryByRole("button", { name: "Return" })).not.toBeInTheDocument(),
    );
  });

  it("queues an issue offline, disables online-only buttons and sends once back online", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderDesk();
      await chooseCopyAndBorrower();
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      const loans = screen.getByRole("heading", { name: "Current loans" }).parentElement!;
      expect(within(loans).getByRole("button", { name: "Return" })).toBeDisabled();
      expect(within(loans).getAllByText("Connect to save this change.").length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Issue copy" }));
      expect(
        await screen.findByText("Saved on this device. It will send when you are back online."),
      ).toBeInTheDocument();
      const active = () =>
        loansOf(LIBRARY_COPY.rvAvailable).filter((row) => row.status === "active");
      expect(active()).toHaveLength(0);

      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(active()).toHaveLength(1));
      expect(active()).toHaveLength(1);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
