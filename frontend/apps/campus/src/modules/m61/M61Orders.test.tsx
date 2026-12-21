import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/health";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addActiveOrder(tenantId: string, learnerId: string, endsOn: string | null) {
  const template = mockDb.medicationOrders[0]!;
  const created = {
    ...template,
    id: `med-order-end-test-${tenantId}`,
    tenantId,
    learnerId,
    name: "Loratadine 5 mg",
    startsOn: "2026-01-01",
    endsOn,
  };
  mockDb.medicationOrders.push(created);
  return created;
}

function addMedOnlyCustomRole(tenantId: string, userId: string) {
  const roleId = `role-med-only-end-${tenantId}`;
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
    id: `ra-med-only-end-${tenantId}`,
    userId,
    roleId,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  });
}

describe("M61 medication order end action", () => {
  it("opens with today, validates against current end without sending, and ends the order on submit", async () => {
    const db = freshDb();
    const baseDate = new Date().toISOString().slice(0, 10);
    const currentEnd = addDays(baseDate, 10);
    const afterEnd = addDays(currentEnd, 2);
    const newEnd = addDays(baseDate, 5);
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const order = addActiveOrder(TENANT.northbridge, learner.id, currentEnd);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Medication" }, T));
      fireEvent.click(await screen.findByRole("button", { name: order.name }, T));
      fireEvent.click(await screen.findByRole("button", { name: "End order" }, T));

      const dialog = await screen.findByRole("dialog", { name: "End medication order" }, T);
      const dateInput = within(dialog).getByLabelText<HTMLInputElement>(/Last day/);
      expect(dateInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(dateInput.value).toBe(dateInput.min);

      fetchSpy.mockClear();
      fireEvent.change(dateInput, { target: { value: afterEnd } });
      fireEvent.click(within(dialog).getByRole("button", { name: "End order" }));
      expect(
        await within(dialog).findByText(
          "Choose a day from today, not after the current end",
          {},
          T,
        ),
      ).toBeVisible();
      const rejectedPosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes(`/medication-orders/${order.id}/end`) && method === "POST";
      });
      expect(rejectedPosts).toHaveLength(0);

      fireEvent.change(dateInput, { target: { value: newEnd } });
      fireEvent.click(within(dialog).getByRole("button", { name: "End order" }));
      expect(await screen.findByText("Order ended", {}, T)).toBeVisible();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);

      const endCalls = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes(`/medication-orders/${order.id}/end`) && method === "POST";
      });
      expect(endCalls).toHaveLength(1);
      const [req, init] = endCalls[0]!;
      const bodyText = req instanceof Request ? await req.clone().text() : String(init?.body ?? "");
      expect(JSON.parse(bodyText)).toEqual({ endsOn: newEnd });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("hides End order from a medication-only role", async () => {
    const db = freshDb();
    const teacher = persona(TENANT.northbridge, "teacher");
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const order = addActiveOrder(TENANT.northbridge, learner.id, null);
    addMedOnlyCustomRole(TENANT.northbridge, teacher.userId);
    renderApp(route, { as: teacher, modules: MODULES, db });
    fireEvent.click(await screen.findByRole("button", { name: order.name }, T));
    expect(await screen.findByRole("button", { name: "Record dose" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "End order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New order" })).not.toBeInTheDocument();
  });

  it("hides End order from a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "End order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New order" })).not.toBeInTheDocument();
  });

  it("disables End order with the offline hint when offline", async () => {
    const db = freshDb();
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const order = addActiveOrder(TENANT.northbridge, learner.id, null);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Medication" }, T));
      fireEvent.click(await screen.findByRole("button", { name: order.name }, T));
      setOnline(online, false);
      expect(await screen.findByRole("button", { name: "End order" }, T)).toBeDisabled();
      expect(screen.getByRole("button", { name: "New order" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});

function pdfFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, {
    type: "application/pdf",
  });
}

describe("M61 new medication order form", () => {
  it("validates empty submit, clears consent on learner change, creates an order with consentFileId only, and lists it", async () => {
    const db = freshDb();
    const nbLearners = mockDb.learners.filter((l) => l.tenantId === TENANT.northbridge);
    const learnerA = nbLearners[0]!;
    const learnerB = nbLearners[1]!;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Medication" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "New order" }, T));

      const dialog = await screen.findByRole("dialog", { name: "New medication order" }, T);
      fetchSpy.mockClear();
      fireEvent.click(within(dialog).getByRole("button", { name: "New order" }));
      expect((await within(dialog).findAllByText("Fill in this field", {}, T)).length).toBe(5);
      expect(within(dialog).getByText("Upload the guardian's consent")).toBeVisible();
      expect(
        fetchSpy.mock.calls.filter(([req, init]) => {
          const url = req instanceof Request ? req.url : String(req);
          const method = req instanceof Request ? req.method : init?.method;
          return url.endsWith("/medication-orders") && method === "POST";
        }),
      ).toHaveLength(0);

      const learnerSelect = within(dialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(2), T);
      fireEvent.change(learnerSelect, { target: { value: learnerA.id } });
      fireEvent.change(within(dialog).getByLabelText<HTMLInputElement>(/Evidence file/), {
        target: { files: [pdfFile("consent-a.pdf")] },
      });
      expect(await within(dialog).findByText("Attached", {}, T)).toBeVisible();

      fireEvent.change(learnerSelect, { target: { value: learnerB.id } });
      expect(within(dialog).queryByText("Attached")).not.toBeInTheDocument();

      fireEvent.change(within(dialog).getByLabelText(/Medication/), {
        target: { value: "Salbutamol inhaler" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Dose/), { target: { value: "2 puffs" } });
      fireEvent.change(within(dialog).getByLabelText(/Route/), { target: { value: "inhaled" } });
      fireEvent.change(within(dialog).getByLabelText(/Schedule/), {
        target: { value: "as_needed" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Stored at/), {
        target: { value: "Clinic cabinet A" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Instructions/), {
        target: { value: "Give before PE if wheezing" },
      });
      fireEvent.change(within(dialog).getByLabelText<HTMLInputElement>(/Evidence file/), {
        target: { files: [pdfFile("consent-b.pdf")] },
      });
      expect(await within(dialog).findByText("Attached", {}, T)).toBeVisible();

      fetchSpy.mockClear();
      fireEvent.click(within(dialog).getByRole("button", { name: "New order" }));
      expect(await screen.findByText("Order added", {}, T)).toBeVisible();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), T);
      expect(await screen.findByRole("button", { name: "Salbutamol inhaler" }, T)).toBeVisible();

      const postCalls = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.endsWith("/medication-orders") && method === "POST";
      });
      expect(postCalls).toHaveLength(1);
      const [req, init] = postCalls[0]!;
      const bodyText = req instanceof Request ? await req.clone().text() : String(init?.body ?? "");
      const body = JSON.parse(bodyText) as Record<string, unknown>;
      expect(typeof body["consentFileId"]).toBe("string");
      expect(Object.keys(body).sort()).toEqual([
        "consentFileId",
        "dose",
        "endsOn",
        "instructions",
        "learnerId",
        "name",
        "route",
        "schedule",
        "startsOn",
        "storedAt",
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows the consent error on a server 422 targeting consentFileId", async () => {
    const db = freshDb();
    const learner = mockDb.learners.find((l) => l.tenantId === TENANT.northbridge)!;
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : init?.method;
      if (url.endsWith("/medication-orders") && method === "POST") {
        return new Response(
          JSON.stringify({
            error: {
              code: "invalid_request",
              message: "Invalid consent file",
              details: [{ path: "consentFileId", message: "Mismatch" }],
            },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Medication" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "New order" }, T));
      const dialog = await screen.findByRole("dialog", { name: "New medication order" }, T);

      const learnerSelect = within(dialog).getByLabelText<HTMLSelectElement>(/Learner/);
      await waitFor(() => expect(learnerSelect.options.length).toBeGreaterThan(1), T);
      fireEvent.change(learnerSelect, { target: { value: learner.id } });
      fireEvent.change(within(dialog).getByLabelText(/Medication/), {
        target: { value: "Cetirizine" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Dose/), { target: { value: "5 mg" } });
      fireEvent.change(within(dialog).getByLabelText(/Stored at/), {
        target: { value: "Shelf 2" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Instructions/), {
        target: { value: "Once daily" },
      });
      fireEvent.change(within(dialog).getByLabelText<HTMLInputElement>(/Evidence file/), {
        target: { files: [pdfFile("consent-422.pdf")] },
      });
      expect(await within(dialog).findByText("Attached", {}, T)).toBeVisible();

      fireEvent.click(within(dialog).getByRole("button", { name: "New order" }));
      expect(await within(dialog).findByText("Upload the guardian's consent", {}, T)).toBeVisible();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
