import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/health";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function ensureActiveOrder(tenantId: string, learnerId: string) {
  const existing = mockDb.medicationOrders.find(
    (o) => o.tenantId === tenantId && (o.endsOn === null || o.endsOn >= "2026-12-18"),
  );
  if (existing) return existing;
  const template = mockDb.medicationOrders[0]!;
  const created = {
    ...template,
    id: `med-order-test-${tenantId}`,
    tenantId,
    learnerId,
    name: "Cetirizine 5 mg",
    startsOn: "2026-01-01",
    endsOn: null,
  };
  mockDb.medicationOrders.push(created);
  return created;
}

function addMedOnlyCustomRole(tenantId: string, userId: string) {
  const roleId = `role-med-only-${tenantId}`;
  const templateRole = mockDb.roles.find((r) => r.tenantId === tenantId)!;
  const templateAssign = mockDb.roleAssignments.find((a) => a.tenantId === tenantId)!;
  mockDb.roles.push({
    ...templateRole,
    id: roleId,
    name: "Medication aide",
    system: false,
    permissions: ["m61.medication.administer"],
  });
  mockDb.roleAssignments.push({
    ...templateAssign,
    id: `ra-med-only-${tenantId}`,
    userId,
    roleId,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  });
}

describe("M61 writes (Health centre)", () => {
  // Load the page first, so that a busy machine does not use up the first test's waiting time.
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M61")?.load();
  }, 20_000);

  it("opens and closes a visit with guardian-notice validation, records a dose, adds/edits an allergy, adds an immunisation and reports an incident", async () => {
    const db = freshDb();
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const nbActiveOrder = ensureActiveOrder(TENANT.northbridge, nbLearner.id);
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });

    // 1. Open a visit
    fireEvent.click(await screen.findByRole("button", { name: "Open visit" }, T));
    const openDialog = await screen.findByRole("dialog", { name: "Open clinic visit" }, T);
    const patientSelect = within(openDialog).getByLabelText<HTMLSelectElement>(/^Patient(?! kind)/);
    await waitFor(() => expect(patientSelect.options.length).toBeGreaterThan(1), T);
    fireEvent.change(patientSelect, { target: { value: nbLearner.roleProfileId } });
    fireEvent.change(within(openDialog).getByLabelText(/Complaint/), {
      target: { value: "Mild headache during math" },
    });
    fireEvent.click(within(openDialog).getByRole("button", { name: "Open visit" }));
    const openedNotice = await screen.findByText("Visit opened", {}, T);
    expect(openedNotice.textContent).not.toContain("headache");

    // 2. Close visit as Sent home: without guardian notice shows field error, then succeeds with notice time
    const visitCard = (await screen.findByText("Mild headache during math", {}, T)).closest("li")!;
    fireEvent.click(within(visitCard).getByRole("button", { name: "Close visit" }));
    const closeDialog = await screen.findByRole("dialog", { name: "Close clinic visit" }, T);
    fireEvent.change(within(closeDialog).getByLabelText(/Outcome/), {
      target: { value: "sent_home" },
    });
    fireEvent.click(within(closeDialog).getByRole("button", { name: "Close visit" }));
    expect(
      await within(closeDialog).findByText("Enter when the guardian was notified", {}, T),
    ).toBeVisible();

    fireEvent.change(within(closeDialog).getByLabelText(/Guardian notified at/), {
      target: { value: "2026-12-18T01:45" },
    });
    fireEvent.change(within(closeDialog).getByLabelText(/Assessment/), {
      target: { value: "Rested 15 minutes; parent collecting" },
    });
    fireEvent.click(within(closeDialog).getByRole("button", { name: "Close visit" }));
    const closedNotice = await screen.findByText("Visit closed", {}, T);
    expect(closedNotice.textContent).not.toContain("Rested 15 minutes");

    // 3. Record a dose on an active order
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Medication" }));
    fireEvent.click(await screen.findByRole("button", { name: nbActiveOrder.name }, T));
    fireEvent.click(await screen.findByRole("button", { name: "Record dose" }, T));
    const doseDialog = await screen.findByRole("dialog", { name: "Record medication dose" }, T);
    fireEvent.change(within(doseDialog).getByLabelText(/Note/), {
      target: { value: "Taken after lunch" },
    });
    fireEvent.click(within(doseDialog).getByRole("button", { name: "Record dose" }));
    const doseNotice = await screen.findByText("Dose recorded", {}, T);
    expect(doseNotice.textContent).not.toContain("Taken after lunch");
    const doseList = await screen.findByRole("list", { name: "Doses given" }, T);
    expect(await within(doseList).findByText("Taken after lunch", {}, T)).toBeVisible();
    expect(within(doseList).queryByRole("button")).not.toBeInTheDocument();

    // 4. Add an allergy (anaphylaxis needs its emergency plan; normal allergy adds and edits, text not in toast)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Allergies" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add allergy" }, T));
    const allergyDialog = await screen.findByRole("dialog", { name: "Add allergy" }, T);
    fireEvent.change(within(allergyDialog).getByLabelText(/Learner/), {
      target: { value: nbLearner.id },
    });
    fireEvent.change(within(allergyDialog).getByLabelText(/Allergen/), {
      target: { value: "Sesame seeds" },
    });
    fireEvent.change(within(allergyDialog).getByLabelText(/Severity/), {
      target: { value: "anaphylaxis" },
    });
    fireEvent.click(within(allergyDialog).getByRole("button", { name: "Add allergy" }));
    expect(
      await within(allergyDialog).findByText(
        "An anaphylaxis allergy needs its emergency plan",
        {},
        T,
      ),
    ).toBeVisible();

    fireEvent.change(within(allergyDialog).getByLabelText(/Severity/), {
      target: { value: "moderate" },
    });
    fireEvent.change(within(allergyDialog).getByLabelText(/Reaction/), {
      target: { value: "Mild hives on arms" },
    });
    fireEvent.click(within(allergyDialog).getByRole("button", { name: "Add allergy" }));
    const allergyNotice = await screen.findByText("Allergy added", {}, T);
    expect(allergyNotice.textContent).not.toContain("Sesame");
    expect(allergyNotice.textContent).not.toContain("hives");

    const allergyCard = (await screen.findByRole("heading", { name: "Sesame seeds" }, T)).closest(
      "li",
    )!;
    fireEvent.click(within(allergyCard).getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: "Edit allergy" }, T);
    fireEvent.change(within(editDialog).getByLabelText(/Allergen/), {
      target: { value: "Toasted sesame" },
    });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save" }));
    const updatedNotice = await screen.findByText("Allergy updated", {}, T);
    expect(updatedNotice.textContent).not.toContain("Toasted sesame");
    expect(await screen.findByRole("heading", { name: "Toasted sesame" }, T)).toBeVisible();

    // 5. Add an immunisation
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Immunisations" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add immunisation" }, T));
    const immDialog = await screen.findByRole("dialog", { name: "Add immunisation" }, T);
    fireEvent.change(within(immDialog).getByLabelText(/Learner/), {
      target: { value: nbLearner.id },
    });
    fireEvent.change(within(immDialog).getByLabelText(/Vaccine/), {
      target: { value: "Tdap booster" },
    });
    fireEvent.click(within(immDialog).getByRole("button", { name: "Add immunisation" }));
    const immNotice = await screen.findByText("Immunisation added", {}, T);
    expect(immNotice.textContent).not.toContain("Tdap");
    expect(await screen.findByRole("heading", { name: "Tdap booster" }, T)).toBeVisible();

    // 6. Report an incident
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
    fireEvent.click(await screen.findByRole("button", { name: "Report incident" }, T));
    const incDialog = await screen.findByRole("dialog", { name: "Report health incident" }, T);
    fireEvent.change(within(incDialog).getByLabelText(/Learner/), {
      target: { value: nbLearner.id },
    });
    fireEvent.change(within(incDialog).getByLabelText(/Place/), {
      target: { value: "North courtyard" },
    });
    fireEvent.change(within(incDialog).getByLabelText(/Guardian notified at/), {
      target: { value: "2026-12-18T01:40" },
    });
    fireEvent.change(within(incDialog).getByLabelText(/Description/), {
      target: { value: "Scraped knee on steps" },
    });
    fireEvent.click(within(incDialog).getByRole("button", { name: "Report incident" }));
    const incNotice = await screen.findByText("Incident reported", {}, T);
    expect(incNotice.textContent).not.toContain("Scraped knee");
    expect(await screen.findByText("Scraped knee on steps", {}, T)).toBeVisible();
  });

  it("queues an offline visit open and sends one POST /clinic-visits on reconnect, while disabling online-only care controls offline", async () => {
    const db = freshDb();
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      await screen.findByRole("list", { name: "Visits" }, T);
      const countVisits = () =>
        mockDb.clinicVisits.filter((v) => v.tenantId === TENANT.northbridge).length;
      const before = countVisits();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Open visit" }));
      const openDialog = await screen.findByRole("dialog", { name: "Open clinic visit" }, T);
      const patientSelect =
        within(openDialog).getByLabelText<HTMLSelectElement>(/^Patient(?! kind)/);
      await waitFor(() => expect(patientSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(patientSelect, { target: { value: nbLearner.roleProfileId } });
      fireEvent.change(within(openDialog).getByLabelText(/Complaint/), {
        target: { value: "Twisted ankle on track" },
      });
      fireEvent.click(within(openDialog).getByRole("button", { name: "Open visit" }));
      const queued = await screen.findByText(
        "Saved on this device — sends when back online",
        {},
        T,
      );
      expect(queued.textContent).not.toContain("ankle");
      expect(countVisits()).toBe(before);

      setOnline(online, true);
      await waitFor(() => expect(countVisits()).toBe(before + 1), T);
      const visitPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/clinic-visits") && method === "POST";
      });
      expect(visitPosts).toHaveLength(1);

      // Online-only care controls are disabled offline
      setOnline(online, false);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Allergies" }));
      expect(await screen.findByRole("button", { name: "Add allergy" }, T)).toBeDisabled();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Immunisations" }));
      expect(await screen.findByRole("button", { name: "Add immunisation" }, T)).toBeDisabled();
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Incidents" }));
      expect(await screen.findByRole("button", { name: "Report incident" }, T)).toBeDisabled();
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("lets a medication-only custom role see the menu entry, only the Medication tab, and record a dose", async () => {
    const db = freshDb();
    const teacher = persona(TENANT.northbridge, "teacher");
    const nbLearner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const nbActiveOrder = ensureActiveOrder(TENANT.northbridge, nbLearner.id);
    addMedOnlyCustomRole(TENANT.northbridge, teacher.userId);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(await screen.findByRole("link", { name: "Health centre" }, T)).toBeVisible();
      expect(await screen.findByRole("tab", { name: "Medication" }, T)).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Visits" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Allergies" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Immunisations" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Incidents" })).not.toBeInTheDocument();

      fireEvent.click(await screen.findByRole("button", { name: nbActiveOrder.name }, T));
      fireEvent.click(await screen.findByRole("button", { name: "Record dose" }, T));
      const doseDialog = await screen.findByRole("dialog", { name: "Record medication dose" }, T);
      fireEvent.click(within(doseDialog).getByRole("button", { name: "Record dose" }));
      expect(await screen.findByText("Dose recorded", {}, T)).toBeVisible();

      const urls = fetchSpy.mock.calls.map(([req]) =>
        req instanceof Request ? req.url : String(req),
      );
      expect(urls.some((u) => u.includes("/clinic-visits"))).toBe(false);
      expect(urls.some((u) => u.includes("/allergies"))).toBe(false);
      expect(urls.some((u) => u.includes("/immunisations"))).toBe(false);
      expect(urls.some((u) => u.includes("/health-incidents"))).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows no write controls to a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open visit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record dose" })).not.toBeInTheDocument();
  });

  it("shows no write controls to a guardian", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open visit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record dose" })).not.toBeInTheDocument();
  });
});
