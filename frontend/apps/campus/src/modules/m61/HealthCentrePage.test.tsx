import {
  ALLERGY,
  CLINIC_VISIT,
  HEALTH_INCIDENT,
  IMMUNISATION,
  MEDICATION_ADMINISTRATION,
  MEDICATION_ORDER,
  mockDb,
  TENANT,
} from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/health";
const title = "Health centre";
const T = { timeout: 5000 } as const;

const M61_PATHS = [
  "/clinic-visits",
  "/allergies",
  "/immunisations",
  "/health-incidents",
  "/medication-orders",
  "/medication-administrations",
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

describe("HealthCentrePage (M61)", () => {
  it("shows five tabs, patient names, expandable assessments, anaphylaxis icon + text, incidents, medication orders and doses, with no AI controls", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    expect(screen.getByText("Restricted health data — every view is recorded")).toBeVisible();
    for (const tab of ["Visits", "Allergies", "Immunisations", "Incidents", "Medication"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }
    expect(screen.queryByRole("button", { name: /assist|\bai\b/i })).not.toBeInTheDocument();

    // Visits: shows "Sent home" outcome, patient name, staff label, and hidden assessment until expanded.
    const visit = mockDb.clinicVisits.find((v) => v.id === CLINIC_VISIT.rvOliverStorm)!;
    const visitList = await screen.findByRole("list", { name: "Visits" }, T);
    const oliverLearner = mockDb.learners.find((l) => l.roleProfileId === visit.patientRefId)!;
    const oliverName = learnerName(oliverLearner.id);
    expect(await within(visitList).findByRole("heading", { name: oliverName }, T)).toBeVisible();
    expect(within(visitList).getByText("Sent home")).toBeVisible();
    const colleague = mockDb.clinicVisits.find(
      (v) => v.tenantId === visit.tenantId && v.patientKind === "staff",
    )!;
    const profile = mockDb.roleProfiles.find((row) => row.id === colleague.patientRefId)!;
    const name = mockDb.people.find((row) => row.id === profile.personId)!.legalName;
    expect(await within(visitList).findByRole("heading", { name }, T)).toBeVisible();
    expect(within(visitList).queryByText(visit.assessment!)).not.toBeInTheDocument();
    fireEvent.click(within(visitList).getByRole("button", { name: "Show assessment" }));
    expect(await within(visitList).findByText(visit.assessment!, {}, T)).toBeVisible();

    // Allergies: severity filter narrows to anaphylaxis row with danger icon and text.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Allergies" }));
    const allergy = mockDb.allergies.find((a) => a.id === ALLERGY.rvLeoPeanut)!;
    const allergyList = await screen.findByRole("list", { name: "Allergies" }, T);
    expect(
      await within(allergyList).findByRole("heading", { name: allergy.allergen }, T),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Severity"), { target: { value: "anaphylaxis" } });
    const filteredAllergies = await screen.findByRole("list", { name: "Allergies" }, T);
    const allergyCard = (
      await within(filteredAllergies).findByRole("heading", { name: allergy.allergen }, T)
    ).closest("li")!;
    expect(allergyCard).toHaveTextContent("Anaphylaxis");
    expect(allergyCard.querySelector("svg")).not.toBeNull();
    expect(allergyCard).toHaveTextContent("Emergency plan on file");
    expect(allergyCard).toHaveTextContent("Verified");

    // Incidents: lists Riverside storm incident with injury badge and emergency tag.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
    const incident = mockDb.healthIncidents.find((i) => i.id === HEALTH_INCIDENT.rvOliverStorm)!;
    const incidentList = await screen.findByRole("list", { name: "Incidents" }, T);
    expect(await within(incidentList).findByText(incident.description, {}, T)).toBeVisible();
    expect(incidentList).toHaveTextContent("During an emergency");

    // Medication: lists active orders and the selected order's doses.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Medication" }));
    const order = mockDb.medicationOrders.find((o) => o.id === MEDICATION_ORDER.rvMiaInhaler)!;
    const orderBtn = await screen.findByRole("button", { name: order.name }, T);
    expect(orderBtn).toBeVisible();
    fireEvent.click(orderBtn);
    const dosesList = await screen.findByRole("list", { name: "Doses given" }, T);
    const refused = mockDb.medicationAdministrations.find(
      (d) => d.id === MEDICATION_ADMINISTRATION.rvMiaRefused,
    )!;
    expect(await within(dosesList).findByText(refused.note!, {}, T)).toBeVisible();
    expect(dosesList).toHaveTextContent("Given");
    expect(dosesList).toHaveTextContent("Refused");
  });

  it("lists immunisations with vaccine, dose, source and evidence on file", async () => {
    renderApp(route, { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Immunisations" }, T));
    const list = await screen.findByRole("list", { name: "Immunisations" }, T);
    const imm = mockDb.immunisations.find((i) => i.id === IMMUNISATION.lsRohanGuardianRecord)!;
    expect(await within(list).findByRole("heading", { name: imm.vaccine }, T)).toBeVisible();
    expect(list).toHaveTextContent("Dose 3");
    expect(list).toHaveTextContent("Guardian record");
    expect(list).toHaveTextContent("Evidence on file");
  });

  it("requests only /clinic-visits on open and fetches other tabs only when opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByRole("list", { name: "Visits" }, T);
      expect(requested(fetch.mock.calls, "/clinic-visits")).toBe(true);
      expect(requested(fetch.mock.calls, "/allergies")).toBe(false);
      expect(requested(fetch.mock.calls, "/immunisations")).toBe(false);
      expect(requested(fetch.mock.calls, "/health-incidents")).toBe(false);
      expect(requested(fetch.mock.calls, "/medication-orders")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allergies" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/allergies")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/health-incidents")).toBe(false);
      expect(requested(fetch.mock.calls, "/medication-orders")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/health-incidents")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/medication-orders")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Medication" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/medication-orders")).toBe(true), T);
      await screen.findByRole("list", { name: "Medication" }, T);
      expect(requested(fetch.mock.calls, "/medication-administrations")).toBe(false);

      fireEvent.click(screen.getAllByRole("button", { pressed: false })[0]!);
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/medication-administrations")).toBe(true),
        T,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a teacher no menu entry, No access on the route and requests no M61 path", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M61_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a guardian no menu entry, No access on the route and requests no M61 path", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M61_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });
});
