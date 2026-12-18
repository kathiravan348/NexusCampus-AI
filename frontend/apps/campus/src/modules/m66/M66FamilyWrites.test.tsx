import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M66 guardian writes and read-only role scoping (Trips & consent)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("lets a guardian give and withdraw consent and pay by wallet for own learner only, with no manager controls", async () => {
    const guardian = persona(TENANT.riverside, "guardian");
    const guardianUser = mockDb.users.find((u) => u.id === guardian.userId)!;
    const ownPersonIds = new Set(
      mockDb.guardianRelationships
        .filter(
          (r) => r.tenantId === TENANT.riverside && r.guardianPersonId === guardianUser.personId,
        )
        .map((r) => r.learnerPersonId),
    );
    const ownLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.riverside && ownPersonIds.has(l.personId),
    )!;
    const otherLearner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.riverside && !ownPersonIds.has(l.personId),
    )!;
    const ownPerson = mockDb.people.find((p) => p.id === ownLearner.personId)!;
    const ownName = ownPerson.preferredName ?? ownPerson.legalName;

    // Ensure a paid open_for_consent trip includes ownLearner + otherLearner, with no prior payment.
    const existingTrip = mockDb.trips.find((tr) => tr.tenantId === TENANT.riverside)!;
    mockDb.trips.push({
      id: "trip-rv-guardian-test",
      tenantId: TENANT.riverside,
      campusId: existingTrip.campusId,
      title: "Planetarium visit",
      leaderStaffProfileId: existingTrip.leaderStaffProfileId,
      staffStaffProfileIds: [],
      learnerIds: [ownLearner.id, otherLearner.id],
      currentVersion: 1,
      status: "open_for_consent",
      createdAt: "2026-12-18T08:00:00Z",
      updatedAt: "2026-12-18T09:00:00Z",
    });
    mockDb.tripVersions.push({
      id: "tv-rv-guardian-test-1",
      tenantId: TENANT.riverside,
      tripId: "trip-rv-guardian-test",
      version: 1,
      departsAt: "2026-12-22T09:00:00Z",
      returnsAt: "2026-12-22T15:00:00Z",
      destination: "City Planetarium",
      itinerary: [{ at: "2026-12-22T10:00:00Z", place: "Dome", activity: "Star show" }],
      overnight: false,
      costPerLearner: 800,
      currency: "GBP",
      changeSummary: null,
      createdAt: "2026-12-18T08:00:00Z",
    });
    // Ensure ownLearner has a wallet with sufficient balance.
    const wallet = mockDb.wallets.find(
      (w) =>
        w.tenantId === TENANT.riverside &&
        w.holderKind === "learner" &&
        w.holderRefId === ownLearner.id,
    );
    if (wallet) {
      wallet.balance = 5000;
      wallet.status = "active";
    } else {
      mockDb.wallets.push({
        id: "wal-rv-guardian-test",
        tenantId: TENANT.riverside,
        holderKind: "learner",
        holderRefId: ownLearner.id,
        currency: "GBP",
        balance: 5000,
        status: "active",
        lowBalanceAlert: null,
        updatedAt: "2026-12-18T08:00:00Z",
      });
    }

    renderApp(route, { as: guardian, modules: MODULES });
    await screen.findByRole("list", { name: "Trips" }, T);

    // No manager controls or AI drafts tab.
    expect(screen.queryByRole("tab", { name: "AI risk drafts" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan trip" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

    // Consents tab: give consent for own learner only (other learner not listed), then withdraw.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    fireEvent.click(await screen.findByRole("button", { name: "Give consent" }, T));
    const consentDialog = await screen.findByRole("dialog", { name: "Give trip consent" }, T);
    fireEvent.change(within(consentDialog).getByLabelText(/Trip/), {
      target: { value: "trip-rv-guardian-test" },
    });
    const learnerSelect = within(consentDialog).getByLabelText(/Learner/) as HTMLSelectElement;
    expect([...learnerSelect.options].map((o) => o.value)).toEqual([ownLearner.id]);
    fireEvent.click(within(consentDialog).getByRole("switch", { name: /Share medical note/ }));
    fireEvent.click(within(consentDialog).getByRole("button", { name: "Record consent" }));
    const consentToast = await screen.findByText("Consent recorded", {}, T);
    expect(consentToast.textContent).not.toContain(ownName);

    const consentList = await screen.findByRole("list", { name: "Consents" }, T);
    const planetariumRow = (
      await within(consentList).findByText("Planetarium visit", {}, T)
    ).closest("li")!;
    fireEvent.click(within(planetariumRow).getByRole("button", { name: "Withdraw consent" }));
    const withdrawDialog = await screen.findByRole("dialog", { name: "Withdraw trip consent" }, T);
    fireEvent.click(within(withdrawDialog).getByRole("button", { name: "Withdraw consent" }));
    const withdrawToast = await screen.findByText("Consent withdrawn", {}, T);
    expect(withdrawToast.textContent).not.toContain(ownName);

    // Payments tab: no Waive payment button; pay by wallet for own learner.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
    expect(screen.queryByRole("button", { name: "Waive payment" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Pay" }, T));
    const payDialog = await screen.findByRole("dialog", { name: "Pay for trip" }, T);
    fireEvent.change(within(payDialog).getByLabelText(/Trip/), {
      target: { value: "trip-rv-guardian-test" },
    });
    expect(await within(payDialog).findByText(/8\.00/, {}, T)).toBeVisible();
    const payLearnerSelect = within(payDialog).getByLabelText(/Learner/) as HTMLSelectElement;
    expect([...payLearnerSelect.options].map((o) => o.value)).toEqual([ownLearner.id]);
    fireEvent.click(within(payDialog).getByRole("button", { name: "Confirm payment" }));
    const payToast = await screen.findByText("Payment recorded", {}, T);
    expect(payToast.textContent).not.toContain(ownName);
    expect(payToast.textContent).not.toContain("8.00");
    await waitFor(
      () =>
        expect(
          mockDb.tripPayments.some(
            (p) => p.tripId === "trip-rv-guardian-test" && p.learnerId === ownLearner.id,
          ),
        ).toBe(true),
      T,
    );
  });

  it("shows no write controls to a learner or to a teacher holding m66.trips.read only", async () => {
    const WRITE_RE =
      /plan trip|edit|new version|open for consent|confirm trip|start trip|complete trip|cancel trip|add risk|approve|accept|reject|give consent|withdraw consent|pay|waive payment|take roll call/i;

    const first = renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    await screen.findByRole("list", { name: "Trips" }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    await screen.findByRole("heading", { name: "Consents", level: 2 }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
    await screen.findByRole("heading", { name: "Payments", level: 2 }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
    first.unmount();

    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = [
      ...teacherRole.permissions.filter((p) => !p.startsWith("m66.")),
      "m66.trips.read",
    ];
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await screen.findByRole("list", { name: "Trips" }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    await screen.findByRole("heading", { name: "Consents", level: 2 }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
    await screen.findByRole("heading", { name: "Payments", level: 2 }, T);
    expect(screen.queryByRole("button", { name: WRITE_RE })).not.toBeInTheDocument();
  });
});
