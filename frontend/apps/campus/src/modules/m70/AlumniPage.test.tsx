import { resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/alumni";
const title = "Alumni & fundraising";
const T = { timeout: 5000 } as const;

const M70_PATHS = [
  "/alumni",
  "/alumni-events",
  "/endowment-funds",
  "/campaigns",
  "/donations",
  "/donor-segments",
  "/appeal-drafts",
] as const;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return new URL(url, "http://localhost").pathname.endsWith(path);
  });
}

afterEach(() => {
  resetMockDb();
});

describe("AlumniPage (M70)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M70")?.load();
  }, 20_000);

  it("shows all five tabs for Northbridge admin with consent masking, restricted funds, refunded donation without provider ref, segment counts and disclosed draft body", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Alumni", "Events", "Fundraising", "Donations", "AI outreach"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Alumni tab: consenting row has mailto link; unsubscribed row has No contact and no email/phone.
    const alumniList = await screen.findByRole("list", { name: "Alumni" }, T);
    const jordanCard = (await within(alumniList).findByText("Jordan Lee", {}, T)).closest("li")!;
    expect(within(jordanCard).getByText("Agreed to contact")).toBeVisible();
    const mailLink = within(jordanCard).getByRole("link", { name: "jordan.lee@example.org" });
    expect(mailLink).toHaveAttribute("href", "mailto:jordan.lee@example.org");

    const ellisCard = within(alumniList).getByText("Ellis Wrenford").closest("li")!;
    expect(within(ellisCard).getByText("Unsubscribed")).toBeVisible();
    expect(within(ellisCard).getByText("No contact")).toBeVisible();
    expect(within(ellisCard).queryByRole("link")).not.toBeInTheDocument();
    expect(within(ellisCard).queryByText(/@/)).not.toBeInTheDocument();

    // Events tab: in-person and online (No limit) events.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Events" }));
    const eventsList = await screen.findByRole("list", { name: "Events" }, T);
    expect(await within(eventsList).findByText("Winter alumni reunion", {}, T)).toBeVisible();
    expect(within(eventsList).getByText("Alumni mentoring webinar")).toBeVisible();
    expect(within(eventsList).getByText("No limit")).toBeVisible();

    // Fundraising tab: restricted fund + campaigns.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Fundraising" }));
    const fundsList = await screen.findByRole("list", { name: "Endowment funds" }, T);
    const libraryFund = (await within(fundsList).findByText("Library endowment", {}, T)).closest(
      "li",
    )!;
    expect(within(libraryFund).getByText("Restricted")).toBeVisible();
    const campaignsList = await screen.findByRole("list", { name: "Campaigns" }, T);
    expect(await within(campaignsList).findByText("Library renewal", {}, T)).toBeVisible();
    expect(within(campaignsList).getByText("Learning resources appeal")).toBeVisible();

    // Donations tab: refunded badge shown; provider reference never rendered.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Donations" }));
    const donationsList = await screen.findByRole("list", { name: "Donations" }, T);
    expect(await within(donationsList).findByText("Receipt AL-RC-NB-001", {}, T)).toBeVisible();
    expect(within(donationsList).getByText(/Refunded /)).toBeVisible();
    expect(screen.queryByText(/pay_demo_/)).not.toBeInTheDocument();

    // AI outreach tab: segment counts without member names; draft body behind Show draft; AI label and no decide control.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI outreach" }));
    const segmentsList = await screen.findByRole("list", { name: "Donor segments" }, T);
    expect(await within(segmentsList).findByText("Recent graduates", {}, T)).toBeVisible();
    expect(within(segmentsList).getByText("1 alumni")).toBeVisible();
    expect(within(segmentsList).getByText("2 alumni")).toBeVisible();
    expect(within(segmentsList).queryByText("Jordan Lee")).not.toBeInTheDocument();
    expect(within(segmentsList).queryByText("Maren Ashvale")).not.toBeInTheDocument();
    expect(within(segmentsList).getAllByText("AI suggestion — a person decides")).toHaveLength(2);

    const draftsList = await screen.findByRole("list", { name: "Appeal drafts" }, T);
    const libraryDraft = (
      await within(draftsList).findByText("Support library renewal", {}, T)
    ).closest("li")!;
    const draftBodyText =
      "Help expand learning resources by contributing to the library renewal campaign.";
    expect(within(libraryDraft).queryByText(draftBodyText)).not.toBeInTheDocument();
    fireEvent.click(within(libraryDraft).getByRole("button", { name: "Show draft" }));
    expect(within(libraryDraft).getByText(draftBodyText)).toBeVisible();
    expect(within(draftsList).getAllByText("AI suggestion — a person decides")).toHaveLength(2);

    // Privacy & read-only checks.
    expect(document.title).not.toContain("Jordan Lee");
    expect(document.title).not.toContain("pay_demo_");
    expect(document.title).not.toContain("Help expand");
    expect(screen.getAllByRole("button", { name: "Accept" }).length).toBeGreaterThan(0);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Alumni" }));
    expect(await screen.findByRole("button", { name: "Add alumnus" }, T)).toBeVisible();
  });

  it("scopes Riverside admin to Riverside rows only including cancelled event and anonymous donation", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const alumniList = await screen.findByRole("list", { name: "Alumni" }, T);
    expect(await within(alumniList).findByText("Rowan Brindle", {}, T)).toBeVisible();
    expect(within(alumniList).getByText("Tess Elmwick")).toBeVisible();
    expect(within(alumniList).queryByText("Jordan Lee")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Events" }));
    const eventsList = await screen.findByRole("list", { name: "Events" }, T);
    const forum = (await within(eventsList).findByText("Alumni learning forum", {}, T)).closest(
      "li",
    )!;
    expect(within(forum).getByText("Cancelled")).toBeVisible();
    expect(within(eventsList).queryByText("Winter alumni reunion")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Donations" }));
    const donationsList = await screen.findByRole("list", { name: "Donations" }, T);
    const anonCard = (await within(donationsList).findByText("Aster Mossfield", {}, T)).closest(
      "li",
    )!;
    expect(within(anonCard).getByText("Anonymous")).toBeVisible();
    expect(within(donationsList).getByText("Receipt pending")).toBeVisible();
    expect(screen.queryByText(/pay_demo_/)).not.toBeInTheDocument();
  });

  it("requests only /alumni (and /programs) on open, and other paths only after their tab opens", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Jordan Lee", {}, T);
      expect(requested(fetchSpy.mock.calls, "/alumni")).toBe(true);
      expect(requested(fetchSpy.mock.calls, "/alumni-events")).toBe(false);
      expect(requested(fetchSpy.mock.calls, "/endowment-funds")).toBe(false);
      expect(requested(fetchSpy.mock.calls, "/campaigns")).toBe(false);
      expect(requested(fetchSpy.mock.calls, "/donations")).toBe(false);
      expect(requested(fetchSpy.mock.calls, "/donor-segments")).toBe(false);
      expect(requested(fetchSpy.mock.calls, "/appeal-drafts")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Events" }));
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/alumni-events")).toBe(true), T);
      expect(requested(fetchSpy.mock.calls, "/endowment-funds")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Fundraising" }));
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/endowment-funds")).toBe(true), T);
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/campaigns")).toBe(true), T);
      expect(requested(fetchSpy.mock.calls, "/donations")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Donations" }));
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/donations")).toBe(true), T);
      expect(requested(fetchSpy.mock.calls, "/donor-segments")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI outreach" }));
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/donor-segments")).toBe(true), T);
      await waitFor(() => expect(requested(fetchSpy.mock.calls, "/appeal-drafts")).toBe(true), T);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("hides the Donations tab and never requests /donations without m70.donation.manage", async () => {
    const admin = persona(TENANT.northbridge, "admin");
    const realMe = await fetch("http://localhost/api/v1/me", {
      headers: { "X-Nexus-Tenant": admin.tenantId, "X-Nexus-User": admin.userId },
    });
    const meBody = (await realMe.json()) as { permissions: string[]; [k: string]: unknown };
    server.use(
      http.get("*/api/v1/me", () =>
        HttpResponse.json({
          ...meBody,
          permissions: meBody.permissions.filter((p) => p !== "m70.donation.manage"),
        }),
      ),
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: admin, modules: MODULES });
      expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
      expect(await screen.findByRole("tab", { name: "Alumni" }, T)).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Donations" })).not.toBeInTheDocument();
      expect(requested(fetchSpy.mock.calls, "/donations")).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows the route guard's Needs a connection heading and no tabs or requests when offline (L0)", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "Needs a connection" }, T)).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Alumni" })).not.toBeInTheDocument();
      for (const path of M70_PATHS) expect(requested(fetchSpy.mock.calls, path)).toBe(false);
    } finally {
      online.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("denies teacher, learner and guardian without m70.alumni.read and hides M70 on Little Steps", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      for (const role of ["teacher", "learner", "guardian"] as const) {
        const rendered = renderApp(route, {
          as: persona(TENANT.northbridge, role),
          modules: MODULES,
        });
        expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
        expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
        for (const path of M70_PATHS) expect(requested(fetchSpy.mock.calls, path)).toBe(false);
        rendered.unmount();
      }

      renderApp("/", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
