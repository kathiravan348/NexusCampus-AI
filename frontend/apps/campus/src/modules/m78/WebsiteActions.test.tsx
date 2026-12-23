import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const SITE = "Riverside school website";
const start = async (tab: string, as: "admin" | "teacher" = "admin") => {
  renderApp("/website", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const openPage = (title: string) => {
  const row = screen.getByText(title, { selector: "summary span" }).closest("details")!;
  fireEvent.click(row.querySelector("summary")!);
  return within(row);
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: ReturnType<typeof within>, name: string) =>
  fireEvent.click(box.getByRole("button", { name }));
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m78.")), ...codes];
}

afterEach(() => {
  resetMockDb();
});

describe("Website actions (M78)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M78")?.load();
  }, 20_000);

  it("publishes a draft and takes it down again", async () => {
    await start("Websites");
    const news = openPage("Open day");
    press(news, "Publish");
    press(await dialog("Publish “Open day”?"), "Publish");
    fireEvent.click(await news.findByRole("button", { name: "Take down" }, T));
    press(await dialog("Take down “Open day”?"), "Take down");
    expect(await news.findByText("Archived", {}, T)).toBeVisible();
    expect(news.queryByRole("button", { name: /Publish|Take down/ })).not.toBeInTheDocument();
  });

  it("takes the site offline, and online only with its start page", async () => {
    const sites = await start("Websites");
    press(sites, "Take offline");
    press(await dialog(`Take ${SITE} offline?`), "Take offline");
    expect(await sites.findByRole("button", { name: "Put online" }, T)).toBeVisible();
    const home = openPage("हमारे विद्यालय में आपका स्वागत है");
    press(home, "Take down");
    press(await dialog("Take down “हमारे विद्यालय में आपका स्वागत है”?"), "Take down");
    expect(await sites.findByText(/needs a published start page/, {}, T)).toBeVisible();
    expect(sites.queryByRole("button", { name: "Put online" })).not.toBeInTheDocument();
  });

  it("changes the address, and refuses one that is no host name", async () => {
    const sites = await start("Websites");
    press(sites, "Change address");
    const box = await dialog("Change address");
    const field = box.getByLabelText("Address");
    expect(field).toHaveValue("www.riverside.example");
    fireEvent.change(field, { target: { value: "https://x" } });
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "School.example.org" } });
    press(box, "Save");
    expect(await sites.findByText("Address: school.example.org", {}, T)).toBeVisible();
  });

  it("accepts an AI draft as a draft page at a chosen path", async () => {
    const drafts = await start("AI drafts");
    press(drafts, "Accept");
    const box = await dialog("Use this draft?");
    fireEvent.change(box.getByLabelText("Path of the new page"), { target: { value: "/library" } });
    press(box, "Accept");
    await waitFor(() => expect(drafts.queryByRole("button")).not.toBeInTheDocument(), T);
    expect(mockDb.websitePages.find((row) => row.path === "/library")?.status).toBe("draft");
  });

  it("dismisses an AI draft without making a page", async () => {
    const before = mockDb.websitePages.length;
    const drafts = await start("AI drafts");
    press(drafts, "Dismiss");
    press(await dialog("Dismiss this draft?"), "Dismiss");
    expect(await drafts.findByText("Dismissed", {}, T)).toBeVisible();
    expect(mockDb.websitePages).toHaveLength(before);
  });

  it("shows each button only with its right", async () => {
    giveTeacher("m78.website.manage");
    const sites = await start("Websites", "teacher");
    expect(sites.getByRole("button", { name: "Change address" })).toBeVisible();
    expect(
      sites.queryByRole("button", { name: /Publish|Take down|Take offline/ }),
    ).not.toBeInTheDocument();
  });

  it("gives a reader no buttons", async () => {
    giveTeacher("m78.website.read");
    const sites = await start("Websites", "teacher");
    expect(sites.queryByRole("button")).not.toBeInTheDocument();
  });
});
