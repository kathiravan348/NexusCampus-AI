import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

/** Plans one departure checkpoint, marks everyone present and clears it, so the trip may start (NEX-831). */
async function countDeparture(card: HTMLElement) {
  const name = "Journey attendance checkpoints";
  const section = await within(card).findByRole("region", { name }, T);
  fireEvent.click(within(section).getByRole("button", { name: "Plan checkpoints" }));
  const plan = await screen.findByRole("dialog", { name: "Plan journey checkpoints" }, T);
  fireEvent.click(within(plan).getAllByRole("button", { name: "Remove checkpoint" })[1]!);
  for (const label of [/Checkpoint name/, /Place name/])
    fireEvent.change(within(plan).getByLabelText(label), { target: { value: "Main gate" } });
  fireEvent.click(within(plan).getByRole("button", { name: "Save" }));
  const people = await within(section).findByRole("list", { name: "Main gate" }, T);
  const buttons = within(people).getAllByRole("button", { name: "Mark present" });
  for (const [index, button] of buttons.entries()) {
    await waitFor(() => expect(button).toBeEnabled(), T);
    fireEvent.click(button);
    await within(section).findByText(new RegExp(`Confirmed: ${index + 1} `), {}, T);
  }
  await within(section).findByText(/Missing: 0/, {}, T);
  fireEvent.click(within(section).getByRole("button", { name: "Clear departure" }));
  const clear = await screen.findByRole("dialog", { name: "Clear checkpoint for departure" }, T);
  fireEvent.click(within(clear).getByRole("button", { name: "Confirm full count and clear" }));
  await within(section).findByText("Cleared to depart", {}, T);
}

afterEach(() => {
  resetMockDb();
});

describe("M66 manager writes and offline roll calls (Trips & consent)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("plans a trip, enforces risk approval before opening consent, adds a version, accepts an AI draft, waives payment and records online + offline roll calls", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
      const tripList = await screen.findByRole("list", { name: "Trips" }, T);

      // 1. Plan trip with version 1 (cost 1500 minor units -> £15.00 preview).
      fireEvent.click(screen.getByRole("button", { name: "Plan trip" }));
      const planDialog = await screen.findByRole("dialog", { name: "Plan trip" }, T);
      await waitFor(
        () => expect(within(planDialog).getAllByRole("checkbox").length).toBeGreaterThan(0),
        T,
      );
      fireEvent.change(within(planDialog).getByLabelText(/Trip title/), {
        target: { value: "Botanical garden trip" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Destination/), {
        target: { value: "Botanical garden" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Cost per learner/), {
        target: { value: "1500" },
      });
      expect(within(planDialog).getByText(/15\.00/)).toBeVisible();
      fireEvent.change(within(planDialog).getByLabelText(/Stop place/), {
        target: { value: "Main gate" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Stop activity/), {
        target: { value: "Guided walk" },
      });
      fireEvent.click(within(planDialog).getByRole("button", { name: "Save trip" }));
      const plannedToast = await screen.findByText("Trip planned", {}, T);
      expect(plannedToast.textContent).not.toContain("Botanical garden");

      // 2. Open trip details -> Open for consent before risk approval -> 409 message.
      const tripCard = (await within(tripList).findByText("Botanical garden trip", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(tripCard).getByRole("button", { name: "Show details" }));
      fireEvent.click(await within(tripCard).findByRole("button", { name: "Open for consent" }, T));
      expect(
        await within(tripCard).findByText(
          "Approve a risk assessment for this version first",
          {},
          T,
        ),
      ).toBeVisible();

      // 3. Add risk assessment and approve it, then open for consent.
      fireEvent.click(within(tripCard).getByRole("button", { name: "Add risk assessment" }));
      const riskDialog = await screen.findByRole("dialog", { name: "Add risk assessment" }, T);
      fireEvent.change(within(riskDialog).getByLabelText(/Hazard/), {
        target: { value: "Slippery greenhouse floor" },
      });
      fireEvent.change(within(riskDialog).getByLabelText(/Controls/), {
        target: { value: "Non-slip footwear and adult supervision" },
      });
      fireEvent.click(within(riskDialog).getByRole("button", { name: "Save risk assessment" }));
      const riskToast = await screen.findByText("Risk assessment added", {}, T);
      expect(riskToast.textContent).not.toContain("Slippery greenhouse floor");

      const approveBtn = await within(tripCard).findByRole("button", { name: "Approve" }, T);
      fireEvent.click(approveBtn);
      expect(await screen.findByText("Risk assessment approved", {}, T)).toBeVisible();

      fireEvent.click(within(tripCard).getByRole("button", { name: "Open for consent" }));
      expect(await screen.findByText("Trip status updated", {}, T)).toBeVisible();

      // 4. Add new version: empty change summary shows field error and sends nothing.
      const createdTrip = mockDb.trips.find((tr) => tr.title === "Botanical garden trip")!;
      const versionsBefore = mockDb.tripVersions.filter((v) => v.tripId === createdTrip.id).length;
      fireEvent.click(within(tripCard).getByRole("button", { name: "New version" }));
      const verDialog = await screen.findByRole("dialog", { name: "Add trip version" }, T);
      fireEvent.click(within(verDialog).getByRole("button", { name: "Save version" }));
      expect(
        await within(verDialog).findByText("Enter a change summary for the new version", {}, T),
      ).toBeVisible();
      expect(mockDb.tripVersions.filter((v) => v.tripId === createdTrip.id)).toHaveLength(
        versionsBefore,
      );

      fireEvent.change(within(verDialog).getByLabelText(/Change summary/), {
        target: { value: "Added glasshouse tour" },
      });
      fireEvent.click(within(verDialog).getByRole("button", { name: "Save version" }));
      expect(
        await screen.findByText("New version saved — guardians are asked again", {}, T),
      ).toBeVisible();

      // 5. Accept a pending AI draft -> creates an UNAPPROVED risk assessment.
      const v2 = mockDb.tripVersions.find((v) => v.tripId === createdTrip.id && v.version === 2)!;
      mockDb.tripAiDrafts.push({
        id: "taid-rv-pending-test",
        tenantId: TENANT.riverside,
        tripVersionId: v2.id,
        aiGenerated: true,
        hazards: [
          { hazard: "Glasshouse heat", likelihood: 2, severity: 3, controls: "Water breaks" },
        ],
        reasons: ["Indoor botanical exhibit."],
        decision: "pending",
        decidedByStaffProfileId: null,
        decidedAt: null,
        createdAt: "2026-12-18T08:00:00Z",
      });
      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI risk drafts" }));
      const tripSelect = await screen.findByLabelText("Trip", {}, T);
      fireEvent.change(tripSelect, { target: { value: createdTrip.id } });
      const draftList = await screen.findByRole("list", { name: "AI risk drafts" }, T);
      fireEvent.click(await within(draftList).findByRole("button", { name: "Accept" }, T));
      expect(
        await screen.findByText(
          "Draft accepted — approve the new risk assessment on the trip",
          {},
          T,
        ),
      ).toBeVisible();
      const fromDraft = mockDb.riskAssessments.find((r) => r.aiDraftId === "taid-rv-pending-test");
      expect(fromDraft).toBeDefined();
      expect(fromDraft?.approvedAt).toBeNull();

      // 6. Waive a payment on Payments tab.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
      fireEvent.click(await screen.findByRole("button", { name: "Waive payment" }, T));
      const waiveDialog = await screen.findByRole("dialog", { name: "Waive trip payment" }, T);
      fireEvent.change(within(waiveDialog).getByLabelText(/Trip/), {
        target: { value: createdTrip.id },
      });
      fireEvent.click(within(waiveDialog).getByRole("button", { name: "Confirm waiver" }));
      const waiveToast = await screen.findByText("Payment waived", {}, T);
      expect(waiveToast.textContent).not.toContain("15.00");

      // 7. Confirm & start trip, then take roll call online and offline (L2 outbox).
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
      const updatedList = await screen.findByRole("list", { name: "Trips" }, T);
      const gardenCard = (
        await within(updatedList).findByText("Botanical garden trip", {}, T)
      ).closest("li")!;
      fireEvent.click(within(gardenCard).getByRole("button", { name: "Show details" }));
      fireEvent.click(await within(gardenCard).findByRole("button", { name: "Confirm trip" }, T));
      // The new version has neither an approved risk check nor consent, so the trip waits.
      await within(gardenCard).findByText(
        "The trip cannot go on while these safety items are open.",
        {},
        T,
      );
      const open = within(gardenCard).getAllByRole("list", { name: /^Safety/ })[0]!;
      expect(within(open).getByText("Consent of every traveller")).toBeVisible();
      fireEvent.click(await within(gardenCard).findByRole("button", { name: "Approve" }, T));
      await screen.findByText("Risk assessment approved", {}, T);
      const planned = mockDb.trips.find((tr) => tr.id === createdTrip.id)!;
      v2.overnight = false;
      for (const learnerId of planned.learnerIds) {
        const { personId } = mockDb.learners.find((l) => l.id === learnerId)!;
        const minor = mockDb.people.find((p) => p.id === personId)!.isMinor;
        const signers = minor
          ? mockDb.guardianRelationships
              .filter((r) => r.learnerPersonId === personId)
              .map((r) => r.guardianPersonId)
          : [personId];
        for (const guardianPersonId of signers)
          mockDb.tripConsents.push({
            id: `consent-${learnerId}-${guardianPersonId}`,
            tenantId: TENANT.riverside,
            tripId: planned.id,
            tripVersion: 2,
            learnerId,
            guardianPersonId,
            decision: "given",
            medicalNoteShared: false,
            at: new Date().toISOString(),
            signatureMethod: "portal_click",
            paperFileId: null,
          });
      }
      fireEvent.click(within(gardenCard).getByRole("button", { name: "Confirm trip" }));
      await waitFor(
        () =>
          expect(
            within(gardenCard).getByRole("button", { name: "Start trip" }),
          ).toBeInTheDocument(),
        T,
      );
      await countDeparture(gardenCard);
      fireEvent.click(within(gardenCard).getByRole("button", { name: "Start trip" }));
      const rollBtn = await within(gardenCard).findByRole("button", { name: "Take roll call" }, T);
      await waitFor(() => expect(rollBtn).toBeEnabled(), T);

      // Online roll call.
      fireEvent.click(rollBtn);
      const rcDialog = await screen.findByRole("dialog", { name: "Take roll call" }, T);
      fireEvent.change(within(rcDialog).getByLabelText(/Roll-call point/), {
        target: { value: "Coach boarding" },
      });
      fireEvent.click(within(rcDialog).getByRole("button", { name: "Save roll call" }));
      const rcToast = await screen.findByText("Roll call recorded", {}, T);
      expect(rcToast.textContent).not.toContain("Coach boarding");

      // Offline: online-only writes disabled, roll call queued and replayed once.
      const countRollCalls = () =>
        mockDb.tripRollCalls.filter((r) => r.tripId === createdTrip.id).length;
      const beforeOffline = countRollCalls();
      fetchSpy.mockClear();

      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Plan trip" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThanOrEqual(1);
      expect(within(gardenCard).getByRole("button", { name: "Complete trip" })).toBeDisabled();

      fireEvent.click(within(gardenCard).getByRole("button", { name: "Take roll call" }));
      const offDialog = await screen.findByRole("dialog", { name: "Take roll call" }, T);
      fireEvent.change(within(offDialog).getByLabelText(/Roll-call point/), {
        target: { value: "Garden exit" },
      });
      fireEvent.click(within(offDialog).getByRole("button", { name: "Save roll call" }));
      expect(
        await screen.findByText("Saved on this device — sends when back online", {}, T),
      ).toBeVisible();
      expect(countRollCalls()).toBe(beforeOffline);
      await waitFor(async () => expect(await db.outbox.count()).toBe(1), T);

      setOnline(online, true);
      await waitFor(() => expect(countRollCalls()).toBe(beforeOffline + 1), T);
      const rcPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/trip-roll-calls") && method === "POST";
      });
      expect(rcPosts).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
    // The longest walk of the suite: 6 s alone, about 20 s when the full check runs everything at once.
  }, 40_000);
});
