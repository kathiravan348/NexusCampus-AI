import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
type Box = ReturnType<typeof within>;
const start = async (tab: string, as: "admin" | "teacher" = "admin") => {
  renderApp("/mobile-apps", { as: persona(TENANT.riverside, as), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: tab }, T));
  return within(await screen.findByRole("list", { name: tab }, T));
};
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const press = (box: Box, name: string) => fireEvent.click(box.getByRole("button", { name }));
const fill = (box: Box, label: string, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });
const rowOf = (list: Box, text: string | RegExp) =>
  within((list.getByText(text) as HTMLElement).closest("li")!);
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m77.")), ...codes];
}

afterEach(() => {
  resetMockDb();
});

describe("Mobile app actions (M77)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M77")?.load();
  }, 20_000);

  it("changes the app's name", async () => {
    const apps = await start("Apps");
    press(apps, "Edit");
    const box = await dialog("Edit Riverside School");
    fill(box, "Name", "");
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    fill(box, "Name", "Riverside Campus");
    press(box, "Save");
    expect(await apps.findByRole("heading", { name: "Riverside Campus" }, T)).toBeVisible();
  });

  it("stops a build, then asks for a newer one and keeps a refused form open", async () => {
    const apps = await start("Apps");
    const waiting = rowOf(apps, "Android 1.1.0 (2)");
    press(waiting, "Stop");
    press(await dialog("Stop the build 1.1.0?"), "Stop");
    await waitFor(() => expect(waiting.queryByRole("button")).not.toBeInTheDocument(), T);
    fireEvent.click(await apps.findByRole("button", { name: "Ask for a build" }, T));
    const box = await dialog("Ask for a build");
    fill(box, "Platform", "android");
    fill(box, "Version", "1.1.0");
    press(box, "Ask for a build");
    expect(await box.findByRole("alert", {}, T)).toBeVisible();
    fill(box, "Version", "1.2.0");
    press(box, "Ask for a build");
    expect(await apps.findByText("Android 1.2.0 (3)", {}, T)).toBeVisible();
  });

  it("sends a tested build to everyone and takes it back", async () => {
    const apps = await start("Apps");
    const ios = rowOf(apps, "iPhone and iPad 1.0.0 (1)");
    press(ios, "Send to the store");
    const box = await dialog("Send version 1.0.0 to the store?");
    expect(within(box.getByLabelText("Who gets it")).getAllByRole("option")).toHaveLength(1);
    press(box, "Send to the store");
    await waitFor(
      () => expect(ios.getAllByRole("button", { name: "Take back" })).toHaveLength(2),
      T,
    );
    fireEvent.click(ios.getAllByRole("button", { name: "Take back" })[1]!);
    press(await dialog("Take this release back?"), "Take back");
    expect(await ios.findByText("Taken back", {}, T)).toBeVisible();
  });

  it("does not offer everyone a build that no tester had", async () => {
    const android = rowOf(await start("Apps"), "Android 1.0.0 (1)");
    press(android, "Send to the store");
    const box = await dialog("Send version 1.0.0 to the store?");
    const options = within(box.getByLabelText("Who gets it")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "For our own testing",
      "For invited testers",
    ]);
  });

  it("changes a store page", async () => {
    const pages = await start("Store pages");
    fireEvent.click(pages.getAllByRole("button", { name: "Edit" })[1]!);
    const box = await dialog("Edit");
    fill(box, "Address of the help page", "http://x.org");
    expect(box.getByRole("button", { name: "Save" })).toBeDisabled();
    fill(box, "Address of the help page", "https://help.example.org/");
    press(box, "Save");
    expect(await pages.findByText(/https:\/\/help\.example\.org/, {}, T)).toBeVisible();
  });

  it("replaces a leaked key once no build uses it", async () => {
    mockDb.mobileAppBuilds = mockDb.mobileAppBuilds.filter((row) => row.finishedAt !== null);
    const keys = await start("Signing keys");
    fireEvent.click(keys.getAllByRole("button", { name: "Replace" })[0]!);
    const box = await dialog("Replace this key?");
    fireEvent.click(box.getByRole("checkbox", { name: /may have seen the key/ }));
    press(box, "Replace");
    expect(await keys.findByText("Revoked", {}, T)).toBeVisible();
    expect(keys.getAllByText("In use")).toHaveLength(2);
  });

  it("shows each button only with its right", async () => {
    giveTeacher("m77.releases.submit");
    const apps = await start("Apps", "teacher");
    expect(apps.getAllByRole("button", { name: "Send to the store" })).toHaveLength(2);
    expect(
      apps.queryByRole("button", { name: /Edit|Ask for a build|Stop|Retire/ }),
    ).not.toBeInTheDocument();
  });

  it("gives a reader no buttons", async () => {
    giveTeacher("m77.apps.read");
    expect((await start("Apps", "teacher")).queryByRole("button")).not.toBeInTheDocument();
  });
});
