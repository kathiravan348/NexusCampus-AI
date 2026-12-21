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
  });

  it("hides End order from a teacher", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "End order" })).not.toBeInTheDocument();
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
      expect(screen.getByText("Needs a connection")).toBeVisible();
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
