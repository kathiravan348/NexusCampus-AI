import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const title = "Trips & consent";
const T = { timeout: 5000 } as const;

const M66_PATHS = [
  "/trips",
  "/trip-versions",
  "/risk-assessments",
  "/trip-consents",
  "/trip-payments",
  "/trip-roll-calls",
  "/trip-ai-drafts",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

afterEach(() => {
  resetMockDb();
});

describe("TripsPage (M66)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows Trips, Consents, Payments and AI risk drafts for Riverside admin with versions, assessments, roll calls, masked secrets and no write controls", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Trips", "Consents", "Payments", "AI risk drafts"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Trips tab: Outdoor learning camp has v2 (overnight, change summary) + earlier v1 + risk assessment.
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const campCard = (await within(tripList).findByText("Outdoor learning camp", {}, T)).closest(
      "li",
    )!;
    expect(within(campCard).getByText("Version 2")).toBeVisible();
    fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));
    expect(await within(campCard).findByText("Overnight", {}, T)).toBeVisible();
    expect(within(campCard).getByText("Destination: Outdoor learning centre")).toBeVisible();
    expect(within(campCard).getByText(/Added a supervised nature workshop/)).toBeVisible();
    const itinerary = within(campCard).getByRole("list", { name: "Itinerary" });
    expect(within(itinerary).getByText("Supervised nature workshop")).toBeVisible();
    const earlierList = within(campCard).getByRole("list", { name: "Earlier versions" });
    expect(within(earlierList).getByText("Version 1")).toBeVisible();
    const riskList = await within(campCard).findByRole("list", { name: "Risk assessments" }, T);
    expect(within(riskList).getAllByText("Road crossing").length).toBeGreaterThanOrEqual(1);
    expect(within(riskList).getAllByText("Likelihood: Low").length).toBeGreaterThanOrEqual(1);
    expect(within(riskList).getAllByText("Severity: High").length).toBeGreaterThanOrEqual(1);

    // Open Science museum visit: roll calls and marks show.
    const museumCard = within(tripList).getByText("Science museum visit").closest("li")!;
    fireEvent.click(within(museumCard).getByRole("button", { name: "Show details" }));
    const rollList = await within(museumCard).findByRole("list", { name: "Roll calls" }, T);
    expect(await within(rollList).findByText("Museum entrance", {}, T)).toBeVisible();
    expect(within(rollList).getByText("Museum exit")).toBeVisible();
    expect(within(rollList).getByText("Missing")).toBeVisible();
    expect(within(rollList).getByText("With guardian")).toBeVisible();

    // Consents tab: paper-scan shows method and no file id or guardian id.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
    const consentList = await screen.findByRole("list", { name: "Consents" }, T);
    expect(await within(consentList).findByText("Paper scan", {}, T)).toBeVisible();
    expect(within(consentList).getByText("Medical note shared")).toBeVisible();
    expect(document.body.textContent).not.toContain("file-trip-camp-consent");
    expect(document.body.textContent).not.toContain("per-");

    // Payments tab: shows amount and method, never provider reference or staff profile id.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
    const paymentList = await screen.findByRole("list", { name: "Payments" }, T);
    expect(await within(paymentList).findByText("Online", {}, T)).toBeVisible();
    expect(within(paymentList).getByText("Waived")).toBeVisible();
    expect(within(paymentList).getAllByText(/12\.00/).length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain("pay_test_trip_0001");

    // AI risk drafts tab: prompts to choose a trip, then shows AI label and no decide controls.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI risk drafts" }));
    expect((await screen.findAllByText("Choose a trip", {}, T)).length).toBeGreaterThanOrEqual(1);
    const tripSelect = screen.getByLabelText("Trip");
    const museumOption = within(tripSelect).getByRole("option", { name: "Science museum visit" });
    fireEvent.change(tripSelect, { target: { value: (museumOption as HTMLOptionElement).value } });
    const draftList = await screen.findByRole("list", { name: "AI risk drafts" }, T);
    expect(await within(draftList).findByText("AI draft — a person decides", {}, T)).toBeVisible();
    expect(within(draftList).getByText("Accepted")).toBeVisible();
    expect(within(draftList).getByText("Crowded exhibit")).toBeVisible();
    expect(within(draftList).getByText("Exhibits may be busy during group visits.")).toBeVisible();

    // Privacy & read-only checks.
    expect(document.title).not.toContain("Outdoor learning centre");
    expect(document.title).not.toContain("12.00");
    expect(
      screen.queryByRole("button", {
        name: /add|create|edit|delete|save|accept|reject|approve|submit|record|mark|withdraw|pay/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows planning trip to Little Steps admin but hides planning trip, AI drafts and risk assessments from Little Steps guardian", async () => {
    const first = renderApp(route, { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
    const adminList = await screen.findByRole("list", { name: "Trips" }, T);
    expect(await within(adminList).findByText("Puppet theatre visit", {}, T)).toBeVisible();
    expect(within(adminList).getByText("Planning")).toBeVisible();
    first.unmount();

    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.littleSteps, "guardian"), modules: MODULES });
      const list = await screen.findByRole("list", { name: "Trips" }, T);
      expect(await within(list).findByText("Garden discovery walk", {}, T)).toBeVisible();
      expect(within(list).queryByText("Puppet theatre visit")).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "AI risk drafts" })).not.toBeInTheDocument();

      const gardenCard = within(list).getByText("Garden discovery walk").closest("li")!;
      expect(within(gardenCard).getByText("1 learner")).toBeVisible();
      fireEvent.click(within(gardenCard).getByRole("button", { name: "Show details" }));
      expect(
        await within(gardenCard).findByText("Destination: Community garden", {}, T),
      ).toBeVisible();
      expect(within(gardenCard).getByText(/Free/)).toBeVisible();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
      const consents = await screen.findByRole("list", { name: "Consents" }, T);
      expect(await within(consents).findByText("Refused", {}, T)).toBeVisible();
      expect(within(consents).getByText("OTP")).toBeVisible();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
      expect(await screen.findByText(/Nothing here yet/i, {}, T)).toBeVisible();

      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);
      expect(requested(fetch.mock.calls, "/risk-assessments")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("scopes Riverside guardian to own child's roll-call marks, consents and payments with no AI drafts or risk assessments", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      const list = await screen.findByRole("list", { name: "Trips" }, T);
      const museumCard = (await within(list).findByText("Science museum visit", {}, T)).closest(
        "li",
      )!;
      expect(within(museumCard).getByText("1 learner")).toBeVisible();
      fireEvent.click(within(museumCard).getByRole("button", { name: "Show details" }));
      const rollList = await within(museumCard).findByRole("list", { name: "Roll calls" }, T);
      const markLists = await within(rollList).findAllByRole(
        "list",
        { name: "Roll-call marks" },
        T,
      );
      expect(markLists).toHaveLength(2);
      for (const marks of markLists) {
        expect(within(marks).getAllByRole("listitem")).toHaveLength(1);
      }

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
      const consentList = await screen.findByRole("list", { name: "Consents" }, T);
      expect(await within(consentList).findAllByRole("listitem", {}, T)).toHaveLength(3);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
      const paymentList = await screen.findByRole("list", { name: "Payments" }, T);
      expect(await within(paymentList).findAllByRole("listitem", {}, T)).toHaveLength(1);

      expect(screen.queryByRole("tab", { name: "AI risk drafts" })).not.toBeInTheDocument();
      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);
      expect(requested(fetch.mock.calls, "/risk-assessments")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("requests only /trips on open, and other M66 paths only when a trip or tab is opened", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      await screen.findByText("Science museum visit", {}, T);
      expect(requested(fetch.mock.calls, "/trips")).toBe(true);
      expect(requested(fetch.mock.calls, "/trip-versions")).toBe(false);
      expect(requested(fetch.mock.calls, "/risk-assessments")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-roll-calls")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-consents")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-payments")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);

      const museumCard = screen.getByText("Science museum visit").closest("li")!;
      fireEvent.click(within(museumCard).getByRole("button", { name: "Show details" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/trip-versions")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/trip-roll-calls")).toBe(true), T);
      await waitFor(() => expect(requested(fetch.mock.calls, "/risk-assessments")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/trip-consents")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-payments")).toBe(false);
      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Consents" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/trip-consents")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/trip-payments")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Payments" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/trip-payments")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI risk drafts" }));
      expect((await screen.findAllByText("Choose a trip", {}, T)).length).toBeGreaterThanOrEqual(1);
      expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(false);

      const tripSelect = screen.getByLabelText("Trip");
      const museumOption = within(tripSelect).getByRole("option", { name: "Science museum visit" });
      fireEvent.change(tripSelect, {
        target: { value: (museumOption as HTMLOptionElement).value },
      });
      await waitFor(() => expect(requested(fetch.mock.calls, "/trip-ai-drafts")).toBe(true), T);
    } finally {
      fetch.mockRestore();
    }
  });

  it("denies a role without m66.trips.read and hides M66 when the plan is disabled", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter((p) => !p.startsWith("m66."));
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const first = renderApp(route, {
        as: persona(TENANT.riverside, "teacher"),
        modules: MODULES,
      });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
      for (const path of M66_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
      first.unmount();

      const plan = mockDb.entitlements.find(
        (x) => x.tenantId === TENANT.northbridge && x.moduleId === "M66",
      )!;
      expect(plan.enabled).toBe(true);
      plan.enabled = false;
      renderApp("/", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
