import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const PAGES = "Pages of Riverside school website";
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));
const show = (role: "admin" | "teacher" = "admin", tenant: string = TENANT.riverside) =>
  renderApp("/website", { as: persona(tenant, role), modules: MODULES });
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () => requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
};
const pageRow = (rows: ReturnType<typeof within>, title: string) =>
  rows.getByText(title, { selector: "summary span" }).closest("details")!;

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Website builder (M78)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M78")?.load();
  }, 20_000);

  it("shows an editor the site with every page, its state and its language", async () => {
    show();
    const sites = await list("Websites");
    expect(sites.getByText("Address: www.riverside.example")).toBeVisible();
    const pages = await list(PAGES);
    expect(pages.getAllByText("Published")).toHaveLength(3);
    expect(pages.getByText("Draft")).toBeVisible();
    expect(pages.getByText("Archived")).toBeVisible();
    expect(
      pages.getByText("हमारे विद्यालय में आपका स्वागत है", { selector: "span" }),
    ).toHaveAttribute("lang", "hi-IN");
    expect(document.body).not.toHaveTextContent(/Northbridge website|Apex website/);
  });

  it("shows page content as plain text, without a live link, image or markup", async () => {
    const home = mockDb.websitePages.find((page) => page.title === "Welcome to our school")!;
    const text = home.blocks.find((block) => block.type === "text")!;
    if (text.type === "text") text.markdown = "<img src=x onerror=alert(1)> [go](javascript:1)";
    show();
    const row = pageRow(await list(PAGES), "Welcome to our school");
    fireEvent.click(row.querySelector("summary")!);
    expect(within(row).getByText("<img src=x onerror=alert(1)> [go](javascript:1)")).toBeVisible();
    expect(within(row).getByText("Picture: The main school building beside a lawn")).toBeVisible();
    expect(within(row).getByText("Link: Admissions (/admissions)")).toBeVisible();
    expect(row.querySelector("a, img, form, iframe")).toBeNull();
    expect(row.innerHTML).not.toContain("fil-m78");
  });

  it("labels AI drafts and offers a decision only while one is open", async () => {
    show();
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "AI drafts" }, T));
    const drafts = await list("AI drafts");
    expect(drafts.getAllByText("Written by AI")).toHaveLength(2);
    expect(drafts.getByText("The library is open on school days.")).toBeVisible();
    expect(drafts.getByText("Waiting for a decision")).toBeVisible();
    expect(drafts.getAllByRole("button")).toHaveLength(2);
  });

  it("shows a teacher published pages only, and asks for no AI drafts", async () => {
    const urls = watch();
    show("teacher");
    const pages = await list(PAGES);
    expect(pages.getAllByText("Published")).toHaveLength(3);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(/Open day|Last term/);
    expect(urls().some((url) => url.includes("website-page-drafts"))).toBe(false);
  });

  it("refuses someone without any of the rights", async () => {
    const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
    role.permissions = role.permissions.filter((code) => !code.startsWith("m78."));
    show("teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the websites cannot be loaded", async () => {
    server.use(http.get("*/api/v1/websites", () => new HttpResponse(null, { status: 500 })));
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
