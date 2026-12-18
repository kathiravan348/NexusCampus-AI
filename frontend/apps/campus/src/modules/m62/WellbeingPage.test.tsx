import {
  BEHAVIOUR_INCIDENT,
  COUNSELLING_SESSION,
  mockDb,
  RISK_SIGNAL,
  SAFEGUARDING_CASE,
  SAFEGUARDING_ENTRY,
  TENANT,
} from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/wellbeing";
const title = "Wellbeing & safeguarding";
const T = { timeout: 5000 } as const;

const M62_PATHS = [
  "/behaviour-points",
  "/behaviour-incidents",
  "/counselling-sessions",
  "/safeguarding-cases",
  "/risk-signals",
  "/chronology",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function learnerName(learnerId: string): string {
  const learner = mockDb.learners.find((l) => l.id === learnerId)!;
  const person = mockDb.people.find((p) => p.id === learner.personId)!;
  return person.preferredName ?? person.legalName;
}

describe("WellbeingPage (M62)", () => {
  it("shows five tabs for Northbridge admin, signed points, filtered high incident with expandable narrative, open case with agency ref and chronology, and empty risk signals", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    expect(screen.getByText("Restricted wellbeing data — every view is recorded")).toBeVisible();
    for (const tab of ["Points", "Incidents", "Counselling", "Safeguarding", "Risk signals"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }
    expect(screen.queryByRole("button", { name: /assist|\bai\b/i })).not.toBeInTheDocument();

    // Points: signed badges for positive and negative entries.
    const pointList = await screen.findByRole("list", { name: "Points" }, T);
    expect(await within(pointList).findByText("+2 Positive", {}, T)).toBeVisible();
    expect(within(pointList).getByText("-3 Negative")).toBeVisible();

    // Incidents: severity filter narrows to Nora's high incident with icon, text and expandable narrative.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
    const incident = mockDb.behaviourIncidents.find(
      (i) => i.id === BEHAVIOUR_INCIDENT.nbNoraOnline,
    )!;
    const noraName = learnerName(incident.learnerIds[0]!);
    await screen.findByRole("list", { name: "Incidents" }, T);
    fireEvent.change(screen.getByLabelText("Severity"), { target: { value: "high" } });
    const filteredIncidents = await screen.findByRole("list", { name: "Incidents" }, T);
    const incidentCard = (
      await within(filteredIncidents).findByRole("heading", { name: noraName }, T)
    ).closest("li")!;
    expect(incidentCard).toHaveTextContent("High");
    expect(incidentCard.querySelector("svg")).not.toBeNull();
    expect(incidentCard).toHaveTextContent("Escalated to a case");
    expect(within(incidentCard).queryByText(incident.narrative)).not.toBeInTheDocument();
    fireEvent.click(within(incidentCard).getByRole("button", { name: "Show details" }));
    expect(await within(incidentCard).findByText(incident.narrative, {}, T)).toBeVisible();

    // Safeguarding: open case shows agency reference and chronology only after selecting the case.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Safeguarding" }));
    const sgCase = mockDb.safeguardingCases.find((c) => c.id === SAFEGUARDING_CASE.nbNoraOnline)!;
    const caseList = await screen.findByRole("list", { name: "Safeguarding" }, T);
    expect(
      await within(caseList).findByText(
        `Agency reference ends ${sgCase.externalReferenceLast4}`,
        {},
        T,
      ),
    ).toBeVisible();
    expect(screen.queryByRole("list", { name: "Chronology" })).not.toBeInTheDocument();
    fireEvent.click(within(caseList).getByRole("button", { name: noraName }));
    const chronology = await screen.findByRole("list", { name: "Chronology" }, T);
    const concern = mockDb.safeguardingChronology.find(
      (e) => e.id === SAFEGUARDING_ENTRY.nbNoraConcern,
    )!;
    const action = mockDb.safeguardingChronology.find(
      (e) => e.id === SAFEGUARDING_ENTRY.nbNoraAction,
    )!;
    const referral = mockDb.safeguardingChronology.find(
      (e) => e.id === SAFEGUARDING_ENTRY.nbNoraReferral,
    )!;
    expect(await within(chronology).findByText(concern.text, {}, T)).toBeVisible();
    expect(within(chronology).getByText(action.text)).toBeVisible();
    expect(within(chronology).getByText(referral.text)).toBeVisible();

    // Risk signals: empty state for Northbridge (switched off).
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Risk signals" }));
    expect(await screen.findByText("No risk signals", {}, T)).toBeVisible();
  });

  it("shows Mia's counselling session for Riverside admin with notes hidden until expanded", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Counselling" }, T));
    const session = mockDb.counsellingSessions.find(
      (s) => s.id === COUNSELLING_SESSION.rvMiaInPerson,
    )!;
    const miaName = learnerName(session.learnerId);
    const list = await screen.findByRole("list", { name: "Counselling" }, T);
    expect(await within(list).findByRole("heading", { name: miaName }, T)).toBeVisible();
    expect(within(list).queryByText(session.notes!)).not.toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Show notes" }));
    expect(await within(list).findByText(session.notes!, {}, T)).toBeVisible();
  });

  it("shows three AI risk signals with reasons and decisions for Harmony admin and no assist button", async () => {
    renderApp(route, { as: persona(TENANT.harmony, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Risk signals" }, T));
    expect(
      await screen.findByText(
        "AI suggestions from attendance and behaviour only. A trained person decides.",
        {},
        T,
      ),
    ).toBeVisible();
    const list = await screen.findByRole("list", { name: "Risk signals" }, T);
    const pending = mockDb.riskSignals.find((s) => s.id === RISK_SIGNAL.hmRachelPending)!;
    const acted = mockDb.riskSignals.find((s) => s.id === RISK_SIGNAL.hmMarcusActedOn)!;
    const dismissed = mockDb.riskSignals.find((s) => s.id === RISK_SIGNAL.hmEthanDismissed)!;
    expect(await within(list).findByText(pending.reasons[0]!, {}, T)).toBeVisible();
    expect(within(list).getByText(acted.reasons[0]!)).toBeVisible();
    expect(within(list).getByText(dismissed.reasons[0]!)).toBeVisible();
    expect(within(list).getByText("Pending")).toBeVisible();
    expect(within(list).getAllByText("Acted on").length).toBeGreaterThanOrEqual(1);
    expect(within(list).getByText("Dismissed")).toBeVisible();
    expect(screen.queryByRole("button", { name: /assist/i })).not.toBeInTheDocument();
  });

  it("requests only /behaviour-points on open and fetches other tabs and chronology only when opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByRole("list", { name: "Points" }, T);
      expect(requested(fetch.mock.calls, "/behaviour-points")).toBe(true);
      expect(requested(fetch.mock.calls, "/behaviour-incidents")).toBe(false);
      expect(requested(fetch.mock.calls, "/counselling-sessions")).toBe(false);
      expect(requested(fetch.mock.calls, "/safeguarding-cases")).toBe(false);
      expect(requested(fetch.mock.calls, "/risk-signals")).toBe(false);
      expect(requested(fetch.mock.calls, "/chronology")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/behaviour-incidents")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/counselling-sessions")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Counselling" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/counselling-sessions")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/safeguarding-cases")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Safeguarding" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/safeguarding-cases")).toBe(true), T);
      await screen.findByRole("list", { name: "Safeguarding" }, T);
      expect(requested(fetch.mock.calls, "/chronology")).toBe(false);
      expect(requested(fetch.mock.calls, "/risk-signals")).toBe(false);

      fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]!);
      await waitFor(() => expect(requested(fetch.mock.calls, "/chronology")).toBe(true), T);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Risk signals" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/risk-signals")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a Northbridge teacher only the Points tab and requests no other M62 read", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "Points you awarded" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Points" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Incidents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Counselling" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Safeguarding" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Risk signals" })).not.toBeInTheDocument();
      for (const path of M62_PATHS.filter((p) => p !== "/behaviour-points")) {
        expect(requested(fetch.mock.calls, path)).toBe(false);
      }
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a guardian no menu entry, No access on the route and requests no M62 path", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M62_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
