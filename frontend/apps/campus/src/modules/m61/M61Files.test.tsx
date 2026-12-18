import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/health";
const T = { timeout: 5000 } as const;

function pdfFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, {
    type: "application/pdf",
  });
}

function oversizedPng(name: string) {
  const file = new File(["x"], name, { type: "image/png" });
  Object.defineProperty(file, "size", { value: 10 * 1024 * 1024 + 1 });
  return file;
}

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function addMedOnlyCustomRole(tenantId: string, userId: string) {
  const roleId = `role-med-only-files-${tenantId}`;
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
    id: `ra-med-only-files-${tenantId}`,
    userId,
    roleId,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  });
}

function ensureAllergyWithPlan(tenantId: string, learnerId: string) {
  const existing = mockDb.allergies.find(
    (a) => a.tenantId === tenantId && a.emergencyPlanFileId !== null,
  );
  if (existing) return existing;
  const template = mockDb.allergies.find((a) => a.tenantId === tenantId) ?? mockDb.allergies[0]!;
  const created = {
    ...template,
    id: `allergy-plan-test-${tenantId}`,
    tenantId,
    learnerId,
    allergen: "Walnuts",
    severity: "anaphylaxis" as const,
    emergencyPlanFileId: "file-fixture-missing-plan",
  };
  mockDb.allergies.push(created);
  return created;
}

function assertCleanLiveRegions(forbidden: readonly string[]) {
  const regions = document.querySelectorAll('[role="status"], [role="alert"], [aria-live]');
  for (const region of regions) {
    const text = (region.textContent ?? "").toLowerCase();
    for (const secret of forbidden) {
      expect(text).not.toContain(secret.toLowerCase());
    }
  }
}

describe("M61 health file controls (D126 / D127)", () => {
  it("refuses anaphylaxis without a plan, validates type/size without requests, attaches plan and evidence, and opens signed URL once without rendering it", async () => {
    const db = freshDb();
    const nbLearners = mockDb.learners.filter((l) => l.tenantId === TENANT.northbridge);
    const learner = nbLearners[0]!;
    const person = mockDb.people.find((p) => p.id === learner.personId);
    const learnerName = person?.preferredName ?? person?.legalName ?? "Learner";
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });

      // Allergies tab → Add allergy
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Allergies" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "Add allergy" }, T));
      const dialog = await screen.findByRole("dialog", { name: "Add allergy" }, T);
      const fileInput = within(dialog).getByLabelText<HTMLInputElement>(/Emergency plan/);
      expect(fileInput).toBeDisabled();

      const learnerSelect = within(dialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(learnerSelect, { target: { value: learner.id } });
      expect(fileInput).not.toBeDisabled();

      fireEvent.change(within(dialog).getByLabelText(/Allergen/), {
        target: { value: "Cashew nuts" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Severity/), {
        target: { value: "anaphylaxis" },
      });

      // Submit refused until a plan is attached
      fireEvent.click(within(dialog).getByRole("button", { name: "Add allergy" }));
      expect(
        await within(dialog).findByText("An anaphylaxis allergy needs its emergency plan", {}, T),
      ).toBeVisible();

      // Wrong type (.txt) and >10 MB PNG refused before any /health-files request
      fetchSpy.mockClear();
      fireEvent.change(fileInput, {
        target: { files: [new File(["hello"], "cashew-secret.txt", { type: "text/plain" })] },
      });
      expect(
        await within(dialog).findByText("Choose a PDF, JPEG or PNG file", {}, T),
      ).toBeVisible();

      fireEvent.change(fileInput, {
        target: { files: [oversizedPng("oversized-plan.png")] },
      });
      expect(await within(dialog).findByText("File must be 10 MB or smaller", {}, T)).toBeVisible();
      const rejectedCalls = fetchSpy.mock.calls.filter(([req]) =>
        (req instanceof Request ? req.url : String(req)).includes("/health-files"),
      );
      expect(rejectedCalls).toHaveLength(0);

      // Attach valid PDF plan
      fireEvent.change(fileInput, {
        target: { files: [pdfFile("cashew-plan-private.pdf")] },
      });
      expect(await within(dialog).findByText("Attached", {}, T)).toBeVisible();
      assertCleanLiveRegions(["cashew-plan-private.pdf", "cashew", learnerName]);

      // Save anaphylaxis allergy with plan
      fireEvent.click(within(dialog).getByRole("button", { name: "Add allergy" }));
      expect(await screen.findByText("Allergy added", {}, T)).toBeVisible();
      assertCleanLiveRegions(["cashew-plan-private.pdf", "cashew", learnerName]);

      const card = (await screen.findByRole("heading", { name: "Cashew nuts" }, T)).closest("li")!;
      expect(within(card).getByText("Emergency plan on file")).toBeVisible();

      // Open plan → window.open called once with noopener,noreferrer; signed URL never in DOM
      fireEvent.click(within(card).getByRole("button", { name: "Open plan" }));
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
      const [openedUrl, target, features] = openSpy.mock.calls[0]!;
      expect(typeof openedUrl).toBe("string");
      expect(target).toBe("_blank");
      expect(features).toBe("noopener,noreferrer");
      expect(document.body.innerHTML).not.toContain(String(openedUrl));
      assertCleanLiveRegions(["cashew-plan-private.pdf", "cashew", learnerName, String(openedUrl)]);

      // Immunisation with evidence file
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Immunisations" }));
      fireEvent.click(await screen.findByRole("button", { name: "Add immunisation" }, T));
      const immDialog = await screen.findByRole("dialog", { name: "Add immunisation" }, T);
      const immLearner = within(immDialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(immLearner.options.length).toBeGreaterThan(1), T);
      fireEvent.change(immLearner, { target: { value: learner.id } });
      fireEvent.change(within(immDialog).getByLabelText(/Vaccine/), {
        target: { value: "MMR dose 2" },
      });
      fireEvent.change(within(immDialog).getByLabelText(/Evidence file/), {
        target: { files: [pdfFile("mmr-card-private.pdf")] },
      });
      expect(await within(immDialog).findByText("Attached", {}, T)).toBeVisible();
      fireEvent.click(within(immDialog).getByRole("button", { name: "Add immunisation" }));
      expect(await screen.findByText("Immunisation added", {}, T)).toBeVisible();

      const immCard = (await screen.findByRole("heading", { name: "MMR dose 2" }, T)).closest(
        "li",
      )!;
      expect(within(immCard).getByText("Evidence on file")).toBeVisible();
      expect(within(immCard).getByRole("button", { name: "Open evidence" })).toBeVisible();
      assertCleanLiveRegions(["mmr-card-private.pdf", learnerName]);
    } finally {
      openSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("disables file attach and open controls offline with Needs a connection and makes no /health-files requests", async () => {
    const db = freshDb();
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    ensureAllergyWithPlan(TENANT.northbridge, learner.id);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Allergies" }, T));
      const openButtons = await screen.findAllByRole("button", { name: "Open plan" }, T);
      expect(openButtons.length).toBeGreaterThan(0);

      // Open the add-allergy dialog and select a learner while online, then go offline
      fireEvent.click(screen.getByRole("button", { name: "Add allergy" }));
      const dialog = await screen.findByRole("dialog", { name: "Add allergy" }, T);
      const learnerSelect = within(dialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(learnerSelect, { target: { value: learner.id } });
      const fileInput = within(dialog).getByLabelText<HTMLInputElement>(/Emergency plan/);
      expect(fileInput).not.toBeDisabled();

      fetchSpy.mockClear();
      setOnline(online, false);

      expect(fileInput).toBeDisabled();
      expect(within(dialog).getByText("Needs a connection")).toBeVisible();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      for (const button of screen.getAllByRole("button", { name: "Open plan" })) {
        expect(button).toBeDisabled();
      }
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
      expect(
        fetchSpy.mock.calls.filter(([req]) =>
          (req instanceof Request ? req.url : String(req)).includes("/health-files"),
        ),
      ).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("shows a generic notice when a file cannot be opened (404) and hides controls from medication-only roles", async () => {
    const db = freshDb();
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    ensureAllergyWithPlan(TENANT.northbridge, learner.id);
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      // Fixture allergy has an emergencyPlanFileId with no uploaded object → 404 → "This file can't be opened"
      const { unmount } = renderApp(route, {
        as: persona(TENANT.northbridge, "admin"),
        modules: MODULES,
        db,
      });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Allergies" }, T));
      const openButtons = await screen.findAllByRole("button", { name: "Open plan" }, T);
      fireEvent.click(openButtons[0]!);
      expect(await screen.findByText("This file can't be opened", {}, T)).toBeVisible();
      expect(openSpy).not.toHaveBeenCalled();
      unmount();

      // Viewer with only m61.medication.administer sees no attach or open controls
      const teacher = persona(TENANT.northbridge, "teacher");
      addMedOnlyCustomRole(TENANT.northbridge, teacher.userId);
      renderApp(route, { as: teacher, modules: MODULES, db });
      expect(await screen.findByRole("tab", { name: "Medication" }, T)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Open plan" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open evidence" })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Emergency plan/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Evidence file/)).not.toBeInTheDocument();
    } finally {
      openSpy.mockRestore();
    }
  });
});
