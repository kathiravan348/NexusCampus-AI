import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
type Box = ReturnType<typeof within>;
const start = async (as: "admin" | "teacher" = "admin") => {
  renderApp("/website", { as: persona(TENANT.riverside, as), modules: MODULES });
  return within(await screen.findByRole("list", { name: "Pages of Riverside school website" }, T));
};
const rowsOf = (pages: Box, title: string) =>
  pages
    .queryAllByText(title, { selector: "summary span" })
    .map((x: HTMLElement) => x.closest("details")!);
const open = (row: HTMLElement) => {
  fireEvent.click(row.querySelector("summary")!);
  return within(row);
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: Box, name: string) => fireEvent.click(box.getByRole("button", { name }));
const fill = (box: Box, label: string | RegExp, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });

afterEach(() => {
  resetMockDb();
});

describe("Page editor (M78)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M78")?.load();
  }, 20_000);

  it("makes a new page as a draft", async () => {
    const pages = await start();
    fireEvent.click(screen.getByRole("button", { name: "New page" }));
    const box = await dialog("New page");
    fill(box, "Language", "en-IN");
    fill(box, "Path of the new page", "/library");
    fill(box, "Title", "Our library");
    press(box, "Link");
    fill(box, "Words of the link", "Admissions");
    fill(box, /^Goes to/, "javascript:alert(1)");
    fill(box, "Title in search results", "Library");
    fill(box, "Description in search results", "Books and more.");
    expect(box.getByRole("button", { name: "Save draft" })).toBeDisabled();
    fill(box, /^Goes to/, "/admissions");
    press(box, "Save draft");
    await waitFor(() => expect(rowsOf(pages, "Our library")).toHaveLength(1), T);
    expect(mockDb.websitePages.at(-1)).toMatchObject({ status: "draft", path: "/library" });
  });

  it("changes a published page in a draft beside it", async () => {
    const pages = await start();
    const home = open(rowsOf(pages, "Welcome to our school")[0]!);
    press(home, "Edit");
    const box = await dialog("Edit “Welcome to our school”");
    const names = () => box.getAllByRole("group").flatMap((x) => x.querySelector("legend") ?? []);
    fireEvent.click(box.getAllByRole("button", { name: "Move down" })[0]!);
    fireEvent.click(box.getAllByRole("button", { name: "Remove" })[2]!);
    expect(names().map((x) => x.textContent)).toEqual(["1. Text", "2. Heading", "3. Link"]);
    fill(box, "Title", "Hello");
    press(box, "Save draft");
    await waitFor(() => expect(rowsOf(pages, "Hello")).toHaveLength(1), T);
    expect(rowsOf(pages, "Welcome to our school")).toHaveLength(1);
    expect(await home.findByText(/already a draft of this page/, {}, T)).toBeVisible();
  });

  it("keeps what was written when someone else saved first", async () => {
    const pages = await start();
    press(open(rowsOf(pages, "Open day")[0]!), "Edit");
    const box = await dialog("Edit “Open day”");
    fill(box, "Title", "My version");
    const row = mockDb.websitePages.find((page) => page.title === "Open day")!;
    row.updatedAt = "2026-12-20T09:00:00Z";
    press(box, "Save draft");
    expect(await box.findByRole("alert", {}, T)).toBeVisible();
    expect(box.getByLabelText("Title")).toHaveValue("My version");
  });

  it("throws a draft away", async () => {
    const pages = await start();
    press(open(rowsOf(pages, "Open day")[0]!), "Throw away draft");
    press(await dialog("Throw away the draft “Open day”?"), "Throw away draft");
    await waitFor(() => expect(rowsOf(pages, "Open day")).toHaveLength(0), T);
  });

  it("keeps the enquiry form on its page", async () => {
    const pages = await start();
    press(open(rowsOf(pages, "Admissions")[0]!), "Edit");
    const box = await dialog("Edit “Admissions”");
    const form = within(box.getByRole("group", { name: "2. Enquiry form" }));
    expect(form.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("gives a reader no way to write", async () => {
    const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
    role.permissions = role.permissions.filter((code) => code !== "m78.website.manage");
    const pages = await start("teacher");
    expect(open(rowsOf(pages, "Admissions")[0]!).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New page" })).not.toBeInTheDocument();
  });
});
