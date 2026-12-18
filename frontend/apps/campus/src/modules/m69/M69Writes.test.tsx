import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp, signInAs } from "../../test/renderApp";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { ChecklistsTab } from "./ChecklistsTab";
import { ExchangeTab } from "./ExchangeTab";
import { LearnersTab } from "./LearnersTab";
import { TransfersTab } from "./TransfersTab";

const route = "/campus/international";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M69 writes: profiles, visas, exchange agreements and enrolments", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M69")?.load();
  }, 20_000);

  it("adds and edits a profile (duplicate -> 409), adds and advances a visa, adds and activates an agreement, nominates, accepts and withdraws enrolments", async () => {
    const existingIds = new Set(
      mockDb.internationalProfiles
        .filter((p) => p.tenantId === TENANT.northbridge)
        .map((p) => p.learnerId),
    );
    const freshLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && !existingIds.has(l.id),
    )!;
    const secondLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && l.id !== freshLearner.id,
    )!;

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const learnerList = await screen.findByRole("list", { name: "Learners" }, T);

    // 1. Add profile for freshLearner -> saved; adding again -> 409 message.
    fireEvent.click(screen.getByRole("button", { name: "Add profile" }));
    const addDialog = await screen.findByRole("dialog", { name: "Add international profile" }, T);
    await waitFor(
      () =>
        expect(
          within(addDialog).getByLabelText("Learner").querySelectorAll("option").length,
        ).toBeGreaterThan(0),
      T,
    );
    fireEvent.change(within(addDialog).getByLabelText("Learner"), {
      target: { value: freshLearner.id },
    });
    fireEvent.change(within(addDialog).getByLabelText("Last 4 characters of passport"), {
      target: { value: "Z4Q9" },
    });
    fireEvent.change(within(addDialog).getByLabelText("Passport expiry date"), {
      target: { value: "2030-05-01" },
    });
    fireEvent.click(within(addDialog).getByRole("button", { name: "Save profile" }));
    const profileToast = await screen.findByText("Profile saved", {}, T);
    expect(profileToast.textContent).not.toContain("Z4Q9");
    expect(profileToast.textContent).not.toContain(freshLearner.id);

    // Duplicate add -> 409 "This learner already has a profile".
    fireEvent.click(screen.getByRole("button", { name: "Add profile" }));
    const dupDialog = await screen.findByRole("dialog", { name: "Add international profile" }, T);
    fireEvent.change(within(dupDialog).getByLabelText("Learner"), {
      target: { value: freshLearner.id },
    });
    fireEvent.change(within(dupDialog).getByLabelText("Last 4 characters of passport"), {
      target: { value: "Z4Q9" },
    });
    fireEvent.change(within(dupDialog).getByLabelText("Passport expiry date"), {
      target: { value: "2030-05-01" },
    });
    fireEvent.click(within(dupDialog).getByRole("button", { name: "Save profile" }));
    expect(
      await within(dupDialog).findByText("This learner already has a profile", {}, T),
    ).toBeVisible();
    fireEvent.click(within(dupDialog).getByRole("button", { name: "Cancel" }));

    // 2. Open visas on new profile, reject 6-digit reference before sending, then add & advance visa.
    const newCard = (await within(learnerList).findByText("Passport ending Z4Q9", {}, T)).closest(
      "li",
    )!;
    fireEvent.click(within(newCard).getByRole("button", { name: "Show visas" }));
    fireEvent.click(await within(newCard).findByRole("button", { name: "Add visa" }, T));
    const visaDialog = await screen.findByRole("dialog", { name: "Add visa record" }, T);
    const visasBefore = mockDb.visaRecords.length;
    fireEvent.change(within(visaDialog).getByLabelText("Last 4 digits of the visa reference"), {
      target: { value: "123456" },
    });
    fireEvent.click(within(visaDialog).getByRole("button", { name: "Save visa" }));
    expect(await within(visaDialog).findByText("Enter exactly 4 digits", {}, T)).toBeVisible();
    expect(mockDb.visaRecords).toHaveLength(visasBefore);

    fireEvent.change(within(visaDialog).getByLabelText("Last 4 digits of the visa reference"), {
      target: { value: "9876" },
    });
    fireEvent.click(within(visaDialog).getByRole("button", { name: "Save visa" }));
    const visaToast = await screen.findByText("Visa saved", {}, T);
    expect(visaToast.textContent).not.toContain("9876");

    // Move planned -> applied -> granted with dates (masked reference •••• 9876 in dialog).
    const visaList = await within(newCard).findByRole("list", { name: "Visa records" }, T);
    const visaItem = (await within(visaList).findByText("Reference ending 9876", {}, T)).closest(
      "li",
    )!;
    fireEvent.click(within(visaItem).getByRole("button", { name: "Mark applied" }));
    expect(await screen.findByText("Visa updated", {}, T)).toBeVisible();
    fireEvent.click(await within(visaItem).findByRole("button", { name: "Mark granted" }, T));
    const grantDialog = await screen.findByRole("dialog", { name: "Mark visa granted" }, T);
    expect(within(grantDialog).getByText("Stored reference: •••• 9876")).toBeVisible();
    fireEvent.change(within(grantDialog).getByLabelText("Issued date"), {
      target: { value: "2027-01-10" },
    });
    fireEvent.change(within(grantDialog).getByLabelText("Expiry date"), {
      target: { value: "2028-01-10" },
    });
    fireEvent.click(within(grantDialog).getByRole("button", { name: "Save visa" }));
    await waitFor(() => expect(within(visaItem).getByText("Granted")).toBeVisible(), T);

    // 3. Exchange tab: add agreement, activate, nominate two learners, accept one, withdraw the other.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Exchange" }));
    const exchangeList = await screen.findByRole("list", { name: "Exchange" }, T);
    fireEvent.click(screen.getByRole("button", { name: "Add agreement" }));
    const agDialog = await screen.findByRole("dialog", { name: "Add exchange agreement" }, T);
    fireEvent.change(within(agDialog).getByLabelText("Partner institution"), {
      target: { value: "Nordic Technical College" },
    });
    fireEvent.click(within(agDialog).getByRole("button", { name: "Save agreement" }));
    const agToast = await screen.findByText("Agreement saved", {}, T);
    expect(agToast.textContent).not.toContain("Nordic Technical College");

    const agCard = (
      await within(exchangeList).findByText("Nordic Technical College", {}, T)
    ).closest("li")!;
    fireEvent.click(within(agCard).getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(within(agCard).getByText("Active")).toBeVisible(), T);

    fireEvent.click(within(agCard).getByRole("button", { name: "Show enrolments" }));
    for (const [learner, term] of [
      [freshLearner.id, "Spring 2027"],
      [secondLearner.id, "Autumn 2027"],
    ] as const) {
      fireEvent.click(await within(agCard).findByRole("button", { name: "Nominate learner" }, T));
      const nomDialog = await screen.findByRole(
        "dialog",
        { name: "Nominate learner for exchange" },
        T,
      );
      fireEvent.change(within(nomDialog).getByLabelText("Learner"), { target: { value: learner } });
      fireEvent.change(within(nomDialog).getByLabelText("Term"), { target: { value: term } });
      fireEvent.click(within(nomDialog).getByRole("button", { name: "Save nomination" }));
      expect(await screen.findByText("Enrolment saved", {}, T)).toBeVisible();
    }

    const enrolList = await within(agCard).findByRole("list", { name: "Exchange enrolments" }, T);
    const firstRow = (await within(enrolList).findByText("Spring 2027", {}, T)).closest("li")!;
    fireEvent.click(within(firstRow).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(within(firstRow).getByText("Accepted")).toBeVisible(), T);

    const secondRow = within(enrolList).getByText("Autumn 2027").closest("li")!;
    fireEvent.click(within(secondRow).getByRole("button", { name: "Withdraw" }));
    const confirmDialog = await screen.findByRole("dialog", { name: "Withdraw enrolment" }, T);
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Confirm withdrawal" }));
    await waitFor(() => expect(within(secondRow).getByText("Withdrawn")).toBeVisible(), T);
  }, 25_000);

  it("disables every write button with Needs a connection when offline and sends nothing", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    signInAs(persona(TENANT.northbridge, "admin"));
    try {
      render(
        <AppProviders
          db={freshDb()}
          createClient={() =>
            createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <LearnerNamesProvider>
            <ExchangeTab />
            <LearnersTab />
            <TransfersTab />
            <ChecklistsTab />
          </LearnerNamesProvider>
        </AppProviders>,
      );

      await screen.findByText("Passport ending J7K2", {}, T);
      await within(
        screen.getByRole("heading", { name: "Exchange" }).closest("section")!,
      ).findByText("Lakeshore University", {}, T);
      await screen.findByText("Applied statistics", {}, T);
      await screen.findByText("Proof of funds", {}, T);

      fetchSpy.mockClear();
      setOnline(online, false);

      expect(screen.getByRole("button", { name: "Add profile" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add agreement" })).toBeDisabled();
      for (const btn of screen.getAllByRole("button", {
        name: /^(Edit|Approve|Reject|Accept|Dismiss)$/,
      })) {
        expect(btn).toBeDisabled();
      }
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThanOrEqual(4);

      fireEvent.click(screen.getByRole("button", { name: "Add profile" }));
      const writes = fetchSpy.mock.calls.filter(([req, init]) => {
        const method = req instanceof Request ? req.method : init?.method;
        return method === "POST" || method === "PATCH";
      });
      expect(writes).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  }, 15_000);
});
