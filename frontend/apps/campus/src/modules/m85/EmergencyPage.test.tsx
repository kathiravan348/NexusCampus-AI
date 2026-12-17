import {
  CRISIS_LOG,
  EMERGENCY_AI_DRAFT,
  EMERGENCY_BROADCAST,
  EMERGENCY_EVENT,
  mockDb,
  MUSTER_ENTRY,
  REUNIFICATION,
  TENANT,
  VISITOR_PASS,
} from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/emergency";
const title = "Emergency & safety";
const T = { timeout: 5000 } as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

describe("EmergencyPage (M85)", () => {
  it("shows five tabs, filters events by mode, lists broadcasts with counts, muster without learner identity, reunifications, crisis log and AI drafts", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Events", "Muster roll", "Reunifications", "Crisis log", "AI drafts"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    const storm = mockDb.emergencyEvents.find((e) => e.id === EMERGENCY_EVENT.rvStorm)!;
    const drill = mockDb.emergencyEvents.find((e) => e.id === EMERGENCY_EVENT.rvLockdownDrill)!;
    expect(await screen.findByRole("heading", { name: storm.title }, T)).toBeVisible();
    expect(screen.getByRole("heading", { name: drill.title })).toBeVisible();

    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "real" } });
    expect(await screen.findByRole("heading", { name: storm.title }, T)).toBeVisible();
    await waitFor(
      () => expect(screen.queryByRole("heading", { name: drill.title })).not.toBeInTheDocument(),
      T,
    );

    fireEvent.click(screen.getByRole("button", { name: storm.title }));
    const broadcasts = await screen.findByRole("list", { name: "Broadcasts" }, T);
    const stormBroadcast = mockDb.emergencyBroadcasts.find(
      (b) => b.id === EMERGENCY_BROADCAST.rvStorm,
    )!;
    expect(await within(broadcasts).findByText(stormBroadcast.message, {}, T)).toBeVisible();
    expect(broadcasts).toHaveTextContent("251 delivered · 260 queued · 6 failed");
    expect(broadcasts).toHaveTextContent("From an AI draft");

    // Muster roll: injured mark with "Learner", never a learner name or id.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Muster roll" }));
    const musterList = await screen.findByRole("list", { name: "Muster roll" }, T);
    expect(await within(musterList).findByText("Injured", {}, T)).toBeVisible();
    expect(within(musterList).getAllByText("Learner").length).toBeGreaterThan(0);
    const injured = mockDb.musterEntries.find((m) => m.id === MUSTER_ENTRY.rvOliverInjured)!;
    const profile = mockDb.roleProfiles.find((p) => p.id === injured.personRefId)!;
    const person = mockDb.people.find((p) => p.id === profile.personId)!;
    for (const part of person.legalName.split(" ")) expect(musterList).not.toHaveTextContent(part);
    expect(musterList).not.toHaveTextContent(injured.personRefId);

    // Reunifications: "Learner" and collector kind, never a learner name or id.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reunifications" }));
    const reunList = await screen.findByRole("list", { name: "Reunifications" }, T);
    expect(await within(reunList).findByText("Authorised person", {}, T)).toBeVisible();
    expect(within(reunList).getAllByText("Learner").length).toBeGreaterThan(0);
    const reun = mockDb.reunifications.find((r) => r.id === REUNIFICATION.rvOliverGuardian)!;
    expect(reunList).not.toHaveTextContent(reun.learnerId);

    // Crisis log: shows entries.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Crisis log" }));
    const crisisList = await screen.findByRole("list", { name: "Crisis log" }, T);
    const decision = mockDb.crisisLogEntries.find((c) => c.id === CRISIS_LOG.rvStormDecision)!;
    expect(await within(crisisList).findByText(decision.text, {}, T)).toBeVisible();

    // AI drafts: rejected draft with reasons and no decision buttons.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI drafts" }));
    const draftList = await screen.findByRole("list", { name: "AI drafts" }, T);
    const rejected = mockDb.emergencyAiDrafts.find(
      (d) => d.id === EMERGENCY_AI_DRAFT.rvStormRejected,
    )!;
    expect(await within(draftList).findByText(rejected.text, {}, T)).toBeVisible();
    expect(draftList).toHaveTextContent(rejected.reasons[0]!);
    expect(draftList).toHaveTextContent("Rejected");
    expect(within(draftList).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the active emergency banner without the event title for Northbridge admin", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const banner = (await screen.findByText("Emergency in progress", {}, T)).closest(
      "[role='status']",
    )!;
    expect(banner).toBeVisible();
    expect(banner).toHaveTextContent("Emergency in progress");
    expect(banner).toHaveTextContent("Drill");
    expect(banner).not.toHaveTextContent("Shelter-in-place drill");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Muster roll" }, T));
    const musterList = await screen.findByRole("list", { name: "Muster roll" }, T);
    const visitor = mockDb.visitorPasses.find((p) => p.id === VISITOR_PASS.nbOfficialInside)!;
    expect(await within(musterList).findByText(visitor.visitorName, {}, T)).toBeVisible();
  });

  it("gives teachers Events, Muster roll and Reunifications only and never requests crisis log or AI drafts", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Events" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Muster roll" })).toBeVisible();
      expect(screen.getByRole("tab", { name: "Reunifications" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Crisis log" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "AI drafts" })).not.toBeInTheDocument();
      await screen.findByRole("list", { name: "Events" }, T);
      expect(requested(fetch.mock.calls, "/crisis-log")).toBe(false);
      expect(requested(fetch.mock.calls, "/emergency-ai-drafts")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a guardian Events only and never requests muster entries", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Events" }, T)).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Muster roll" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Reunifications" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Crisis log" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "AI drafts" })).not.toBeInTheDocument();
      await screen.findByRole("list", { name: "Events" }, T);
      expect(requested(fetch.mock.calls, "/muster-entries")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a user without M85 permission no menu entry and No access on the route", async () => {
    const who = persona(TENANT.riverside, "guardian");
    const roleIds = new Set(
      mockDb.roleAssignments
        .filter((a) => a.tenantId === who.tenantId && a.userId === who.userId)
        .map((a) => a.roleId),
    );
    const saved = new Map<string, readonly string[]>();
    for (const role of mockDb.roles) {
      if (roleIds.has(role.id)) {
        saved.set(role.id, [...role.permissions]);
        role.permissions = role.permissions.filter((p) => !p.startsWith("m85."));
      }
    }
    try {
      renderApp(route, { as: who, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      for (const role of mockDb.roles) {
        const orig = saved.get(role.id);
        if (orig) role.permissions = [...orig];
      }
    }
  });
});
