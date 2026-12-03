import { ELECTIVE_REGISTRATION, LEARNER, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { RegistrationWindows } from "./RegistrationWindows";

function renderWindows(role = "admin") {
  signInAs(persona(TENANT.northbridge, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RegistrationWindows />
    </AppProviders>,
  );
}

async function openWindow(status: "Open" | "Closed") {
  const list = await screen.findByRole("list", { name: "Registration windows" });
  const item = within(list).getByText(status).closest("li")!;
  fireEvent.click(within(item).getByRole("button", { name: "View requests" }));
  return screen.findByRole("list", { name: "Elective requests" });
}

function nameOf(learnerId: string) {
  const learner = mockDb.learners.find((row) => row.id === learnerId)!;
  return mockDb.people.find((row) => row.id === learner.personId)!.legalName;
}

async function rowOf(requests: HTMLElement, learnerId: string) {
  return (await within(requests).findByText(nameOf(learnerId))).closest("li")!;
}

const request = (id: string) => mockDb.electiveRegistrations.find((row) => row.id === id)!;

describe("RegistrationWindows", () => {
  it("shows a closed window's decided requests with who decided", async () => {
    renderWindows();
    const list = await screen.findByRole("list", { name: "Registration windows" });
    expect(within(list).getByText("Draft")).toBeInTheDocument();
    expect(within(list).getAllByText("6–18 credits per learner")).toHaveLength(2);
    const requests = await openWindow("Closed");
    expect(within(requests).getByText("Confirmed")).toBeInTheDocument();
    expect(within(requests).getByText("Not accepted")).toBeInTheDocument();
    expect(within(requests).getAllByText(/^Decided by .+, /)).toHaveLength(2);
    expect(within(requests).queryByRole("group", { name: "Decision" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to windows" }));
    expect(await screen.findByRole("list", { name: "Registration windows" })).toBeInTheDocument();
  });

  it("confirms a submitted request and rejects a waitlisted one after confirming", async () => {
    renderWindows();
    const requests = await openWindow("Open");
    const aiden = await rowOf(requests, LEARNER.nbAiden);
    fireEvent.click(within(aiden).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(request(ELECTIVE_REGISTRATION.nbSubmitted).status).toBe("confirmed"),
    );
    expect(await within(aiden).findByText(/^Decided by .+, /)).toBeInTheDocument();
    expect(within(aiden).queryByRole("group", { name: "Decision" })).not.toBeInTheDocument();

    const nora = await rowOf(requests, LEARNER.nbNora);
    expect(within(nora).queryByRole("button", { name: "Waitlist" })).not.toBeInTheDocument();
    fireEvent.click(within(nora).getByRole("button", { name: "Reject" }));
    expect(
      within(nora).getByText("Reject this request? The learner will see it was not accepted."),
    ).toBeInTheDocument();
    fireEvent.click(within(nora).getByRole("button", { name: "Yes, reject" }));
    await waitFor(() =>
      expect(request(ELECTIVE_REGISTRATION.nbWaitlisted).status).toBe("rejected"),
    );
    const jordan = await rowOf(requests, LEARNER.nbJordan);
    expect(within(jordan).queryByRole("group", { name: "Decision" })).not.toBeInTheDocument();
  });

  it("waitlists a request and shows the fixed text when it changed meanwhile", async () => {
    renderWindows();
    const requests = await openWindow("Open");
    const aiden = await rowOf(requests, LEARNER.nbAiden);
    fireEvent.click(within(aiden).getByRole("button", { name: "Waitlist" }));
    await waitFor(() =>
      expect(request(ELECTIVE_REGISTRATION.nbSubmitted).status).toBe("waitlisted"),
    );
    const nora = await rowOf(requests, LEARNER.nbNora);
    const index = mockDb.electiveRegistrations.findIndex(
      (row) => row.id === ELECTIVE_REGISTRATION.nbWaitlisted,
    );
    mockDb.electiveRegistrations[index] = {
      ...mockDb.electiveRegistrations[index]!,
      status: "withdrawn",
    };
    fireEvent.click(within(nora).getByRole("button", { name: "Confirm" }));
    expect(
      await within(nora).findByText(
        "This request changed or its window is not open. Refresh and try again.",
      ),
    ).toBeInTheDocument();
  });

  it("gives a teacher no decisions", async () => {
    renderWindows("teacher");
    const read = await openWindow("Open");
    await rowOf(read, LEARNER.nbAiden);
    expect(within(read).queryByRole("group", { name: "Decision" })).not.toBeInTheDocument();
  });

  it("disables decisions offline with the reason", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderWindows();
      const requests = await openWindow("Open");
      const aiden = await rowOf(requests, LEARNER.nbAiden);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(within(aiden).getByRole("button", { name: "Confirm" })).toBeDisabled();
      expect(within(aiden).getByText("Connect to save this change.")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
