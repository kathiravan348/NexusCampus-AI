import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));
const open = async (name: string) =>
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () =>
    requests.mock.calls.map(([request]) =>
      request instanceof Request ? request.url : String(request),
    );
};

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Trust centre (M82)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M82")?.load();
  }, 20_000);

  it("opens the public page without signing in and asks only for public content", async () => {
    const urls = watch();
    renderApp("/trust", { modules: MODULES });
    expect(await screen.findByRole("heading", { name: "Trust centre", level: 1 }, T)).toBeVisible();
    expect(await screen.findByText("Some parts are slower than usual.", {}, T)).toBeVisible();
    expect((await list("Service status")).getByText("Mobile sync")).toBeVisible();
    const incidents = await list("Incidents");
    expect(incidents.getAllByRole("heading")[0]).toHaveTextContent(
      "Delayed mobile synchronisation",
    );
    expect((await list("Who processes data")).getByText("No longer used")).toBeVisible();
    expect(screen.getByText(/Times are in UTC/)).toBeVisible();
    const trust = urls().filter((url) => url.includes("/trust/"));
    expect(trust).toHaveLength(4);
    expect(trust.some((url) => url.includes("residency"))).toBe(false);
    expect(document.body).not.toHaveTextContent(/fil-m82|Riverside|Apex/);
  });

  it("never shows a planned or outdated certificate as certified", async () => {
    const iso = mockDb.trustCertifications.find((row) => row.standard === "iso_27001")!;
    iso.validUntil = "2026-02-01";
    renderApp("/trust", { modules: MODULES });
    const certificates = await list("Certifications");
    const cardOf = (name: string) =>
      within(certificates.getByRole("heading", { name }).closest("li")!);
    expect(cardOf("ISO 27001").getByText("Expired")).toBeVisible();
    expect(cardOf("ISO 27701").getByText("Planned")).toBeVisible();
    expect(cardOf("ISO 27701").queryByText(/Issued by/)).not.toBeInTheDocument();
    expect(cardOf("SOC 2 Type II").getByText("In progress")).toBeVisible();
    expect(certificates.getAllByText("Certified")).toHaveLength(1);
  });

  it("opens a public report, and offers none for a confidential one", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    renderApp("/trust", { modules: MODULES });
    const certificates = await list("Certifications");
    expect(certificates.getAllByRole("button")).toHaveLength(1);
    const button = certificates.getByRole("button", {
      name: "Download the report: DPDP compliance assessment",
    });
    fireEvent.click(button);
    await expect.poll(() => opened.mock.calls.length, T).toBe(1);
    expect(opened.mock.calls[0]).toEqual([expect.stringMatching(/^https:/), "_blank", "noopener"]);
    server.use(
      http.get("*/trust/certifications/:id/report", () => new HttpResponse(null, { status: 404 })),
    );
    fireEvent.click(button);
    expect(await certificates.findByRole("alert", {}, T)).toBeVisible();
  });

  it("keeps the language that a visitor picks", async () => {
    const first = renderApp("/trust", { modules: MODULES });
    fireEvent.change(await screen.findByLabelText("Language", {}, T), {
      target: { value: "ta-IN" },
    });
    expect(await screen.findByRole("heading", { name: "நம்பிக்கை மையம்" }, T)).toBeVisible();
    expect(document.documentElement.lang).toBe("ta-IN");
    first.unmount();
    renderApp("/trust", { modules: MODULES });
    expect(await screen.findByRole("heading", { name: "நம்பிக்கை மையம்" }, T)).toBeVisible();
  });

  it("shows an admin where their own data is kept, and what is outside their region", async () => {
    renderApp("/trust-centre", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Where our data is kept");
    const stores = await list("Where our data is kept");
    const backup = within(stores.getByRole("heading", { name: "Backups" }).closest("li")!);
    expect(backup.getByText("Outside your home region")).toBeVisible();
    expect(backup.getByText(/United States/)).toBeVisible();
    expect(stores.getAllByText("Outside your home region")).toHaveLength(1);
    expect(screen.getByText("Some data is kept outside your home region.")).toBeVisible();
  });

  it("gives a guardian no residency tab and sends no such request", async () => {
    const urls = watch();
    renderApp("/trust-centre", { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    await list("Service status");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(urls().some((url) => url.includes("residency"))).toBe(false);
  });

  it("offers a retry when the status cannot be loaded", async () => {
    server.use(http.get("*/api/v1/trust/status", () => new HttpResponse(null, { status: 500 })));
    renderApp("/trust", { modules: MODULES });
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });

  it("says so calmly when the installation has no status or location report yet", async () => {
    const none = () => HttpResponse.json({ error: { code: "not_found" } }, { status: 404 });
    server.use(
      http.get("*/api/v1/trust/status", none),
      http.get("*/api/v1/trust/residency-report", none),
    );
    renderApp("/trust-centre", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByText("No status yet", {}, T)).toBeVisible();
    await open("Where our data is kept");
    expect(await screen.findByText("No report yet", {}, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: /try again|retry/i })).toBeNull();
  });
});
