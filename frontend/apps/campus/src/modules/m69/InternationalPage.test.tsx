import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/international";
const title = "International & mobility";
const T = { timeout: 5000 } as const;

const M69_PATHS = [
  "/international-profiles",
  "/visa-records",
  "/exchange-agreements",
  "/exchange-enrolments",
  "/credit-transfers",
  "/mobility-checklists",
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

describe("InternationalPage (M69)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M69")?.load();
  }, 20_000);

  it("shows all four tabs for Northbridge admin with last-4 passports, visas, enrolments, rejected transfer reason and AI checklists", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();

    for (const tab of ["Learners", "Exchange", "Credit transfers", "AI checklists"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }

    // Learners tab: last-4 passport, country names, no file ids; visas load on open.
    const learnerList = await screen.findByRole("list", { name: "Learners" }, T);
    expect(await within(learnerList).findByText("Passport ending J7K2", {}, T)).toBeVisible();
    expect(within(learnerList).getByText("Passport ending D3F8")).toBeVisible();
    expect(within(learnerList).getByText(/Spain, Portugal/)).toBeVisible();
    expect(within(learnerList).queryByText(/file-inpr-/)).not.toBeInTheDocument();

    const sofiaCard = within(learnerList).getByText("Passport ending J7K2").closest("li")!;
    fireEvent.click(within(sofiaCard).getByRole("button", { name: "Show visas" }));
    const visaList = await within(sofiaCard).findByRole("list", { name: "Visa records" }, T);
    expect(await within(visaList).findByText("Reference ending V2W6", {}, T)).toBeVisible();
    expect(within(visaList).getByText("1 file on record")).toBeVisible();
    expect(within(visaList).getByText(/Up to 20 hours of work a week in term/)).toBeVisible();
    expect(within(visaList).queryByText(/file-vsar-/)).not.toBeInTheDocument();

    // Exchange tab: agreements and enrolments on open.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Exchange" }));
    const exchangeList = await screen.findByRole("list", { name: "Exchange" }, T);
    expect(await within(exchangeList).findByText("Lakeshore University", {}, T)).toBeVisible();
    expect(within(exchangeList).getByText("Ferncrest Institute of Studies")).toBeVisible();
    const lakeshoreCard = within(exchangeList).getByText("Lakeshore University").closest("li")!;
    fireEvent.click(within(lakeshoreCard).getByRole("button", { name: "Show enrolments" }));
    const enrolmentList = await within(lakeshoreCard).findByRole(
      "list",
      { name: "Exchange enrolments" },
      T,
    );
    expect(await within(enrolmentList).findAllByText("Autumn 2026", {}, T)).toHaveLength(2);
    expect(within(enrolmentList).getByText("In progress")).toBeVisible();
    expect(within(enrolmentList).getByText("Completed")).toBeVisible();

    // Credit transfers tab: statuses, rejected reason, evidence file count, no file ids, no decide button.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Credit transfers" }));
    const transferList = await screen.findByRole("list", { name: "Credit transfers" }, T);
    expect(await within(transferList).findByText("Applied statistics", {}, T)).toBeVisible();
    expect(within(transferList).getByText("Materials science")).toBeVisible();
    expect(
      within(transferList).getByText(/Course content does not match the programme/),
    ).toBeVisible();
    expect(within(transferList).getByText("2 evidence files")).toBeVisible();
    expect(within(transferList).getByText("Not decided")).toBeVisible();
    expect(within(transferList).queryByText(/file-crtr-/)).not.toBeInTheDocument();

    // AI checklists tab: AI label on every row, decisions, no decide control.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI checklists" }));
    const checklistList = await screen.findByRole("list", { name: "AI checklists" }, T);
    expect(
      (await within(checklistList).findAllByText("AI suggestion — a person decides", {}, T)).length,
    ).toBe(2);
    expect(within(checklistList).getByText("Pending")).toBeVisible();
    expect(within(checklistList).getByText("Accepted")).toBeVisible();
    expect(within(checklistList).getByText("Not decided")).toBeVisible();
    expect(within(checklistList).getByText("Proof of funds")).toBeVisible();

    // Privacy & out-of-scope action checks.
    expect(document.title).not.toContain("J7K2");
    expect(document.title).not.toContain("V2W6");
    expect(document.title).not.toContain("file-");
    expect(
      screen.queryByRole("button", {
        name: /delete|upload/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("scopes Riverside admin to Riverside rows only", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const learnerList = await screen.findByRole("list", { name: "Learners" }, T);
    expect(await within(learnerList).findByText("Passport ending P5Q1", {}, T)).toBeVisible();
    expect(within(learnerList).queryByText("Passport ending J7K2")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Exchange" }));
    const exchangeList = await screen.findByRole("list", { name: "Exchange" }, T);
    expect(await within(exchangeList).findByText("Collège Montclair", {}, T)).toBeVisible();
    expect(within(exchangeList).queryByText("Lakeshore University")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI checklists" }));
    const checklistList = await screen.findByRole("list", { name: "AI checklists" }, T);
    expect(await within(checklistList).findByText("Dismissed", {}, T)).toBeVisible();
    expect(within(checklistList).getByText("AI suggestion — a person decides")).toBeVisible();
  });

  it("requests only /international-profiles on open, visas on learner open, and other paths only after their tab opens", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      await screen.findByText("Passport ending J7K2", {}, T);
      expect(requested(fetch.mock.calls, "/international-profiles")).toBe(true);
      expect(requested(fetch.mock.calls, "/visa-records")).toBe(false);
      expect(requested(fetch.mock.calls, "/exchange-agreements")).toBe(false);
      expect(requested(fetch.mock.calls, "/exchange-enrolments")).toBe(false);
      expect(requested(fetch.mock.calls, "/credit-transfers")).toBe(false);
      expect(requested(fetch.mock.calls, "/mobility-checklists")).toBe(false);

      const sofiaCard = screen.getByText("Passport ending J7K2").closest("li")!;
      fireEvent.click(within(sofiaCard).getByRole("button", { name: "Show visas" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/visa-records")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/exchange-agreements")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Exchange" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/exchange-agreements")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/exchange-enrolments")).toBe(false);

      const lakeshoreCard = (await screen.findByText("Lakeshore University", {}, T)).closest("li")!;
      fireEvent.click(within(lakeshoreCard).getByRole("button", { name: "Show enrolments" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/exchange-enrolments")).toBe(true),
        T,
      );
      expect(requested(fetch.mock.calls, "/credit-transfers")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Credit transfers" }));
      await waitFor(() => expect(requested(fetch.mock.calls, "/credit-transfers")).toBe(true), T);
      expect(requested(fetch.mock.calls, "/mobility-checklists")).toBe(false);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI checklists" }));
      await waitFor(
        () => expect(requested(fetch.mock.calls, "/mobility-checklists")).toBe(true),
        T,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("keeps cached learner rows visible offline under a status line and gates AI checklists (L1)", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    let onlineSpy: ReturnType<typeof vi.spyOn> | undefined;
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      const learnerList = await screen.findByRole("list", { name: "Learners" }, T);
      expect(await within(learnerList).findByText("Passport ending J7K2", {}, T)).toBeVisible();
      expect(requested(fetch.mock.calls, "/mobility-checklists")).toBe(false);

      fetch.mockClear();
      onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));

      expect(
        await screen.findByText(
          "Offline: showing the records saved on this device. Changes need a connection.",
          {},
          T,
        ),
      ).toBeVisible();
      expect(within(learnerList).getByText("Passport ending J7K2")).toBeVisible();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI checklists" }));
      expect(await screen.findByText("Connect to see checklists", {}, T)).toBeVisible();
      expect(requested(fetch.mock.calls, "/mobility-checklists")).toBe(false);
    } finally {
      onlineSpy?.mockRestore();
      window.dispatchEvent(new Event("online"));
      fetch.mockRestore();
    }
  });

  it("denies teacher, learner and guardian without m69.international.read and hides M69 on Little Steps", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      for (const role of ["teacher", "learner", "guardian"] as const) {
        const rendered = renderApp(route, {
          as: persona(TENANT.northbridge, role),
          modules: MODULES,
        });
        expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
        expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
        for (const path of M69_PATHS) expect(requested(fetch.mock.calls, path)).toBe(false);
        rendered.unmount();
      }

      renderApp("/", { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1 }, T)).toBeVisible();
      expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
    } finally {
      fetch.mockRestore();
    }
  });
});
