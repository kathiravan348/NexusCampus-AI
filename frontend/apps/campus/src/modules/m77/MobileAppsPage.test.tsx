import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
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
const show = (tenant: string = TENANT.riverside, role: "admin" | "teacher" = "admin") =>
  renderApp("/mobile-apps", { as: persona(tenant, role), modules: MODULES });
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m77.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("White-label apps (M77)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M77")?.load();
  }, 20_000);

  it("shows the app with its builds, newest first, and where each was released", async () => {
    show();
    const apps = await list("Apps");
    expect(apps.getByRole("heading", { name: "Riverside School" })).toBeVisible();
    const builds = await list("Builds of Riverside School");
    expect(builds.getAllByText(/^(iPhone and iPad|Android) \d/)[0]).toHaveTextContent("1.1.0 (2)");
    expect(builds.getByText("Being built")).toBeVisible();
    expect(builds.getByText("Available")).toBeVisible();
    expect(builds.getByText("Ready to send")).toBeVisible();
    expect(builds.getByText("The screenshots do not match the current version.")).toBeVisible();
    expect(document.body).not.toHaveTextContent(/fil-m77|Little Steps|demo-release|stf-/);
  });

  it("explains a failed build, and never prints an unknown failure key", async () => {
    const first = show(TENANT.littleSteps);
    expect(await screen.findByText("The app could not be signed.", {}, T)).toBeVisible();
    first.unmount();
    mockDb.mobileAppBuilds.find((row) => row.status === "failed")!.failureKey =
      "m77.build.failure.unknown";
    show(TENANT.littleSteps);
    expect(await screen.findByText("The build did not work.", {}, T)).toBeVisible();
    expect(document.body).not.toHaveTextContent("failure.unknown");
  });

  it("shows the store pages in their own language, with addresses as text", async () => {
    show();
    await open("Store pages");
    const pages = await list("Store pages");
    expect(pages.getByRole("heading", { name: "रिवरसाइड विद्यालय" })).toHaveAttribute(
      "lang",
      "hi-IN",
    );
    expect(pages.getAllByText(/Privacy policy: https:/)).toHaveLength(3);
    expect(pages.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows which keys sign the apps, without any key material", async () => {
    show();
    await open("Signing keys");
    const keys = await list("Signing keys");
    expect(keys.getAllByText("In use")).toHaveLength(2);
    expect(keys.getByText("Replaced")).toBeVisible();
    expect(keys.getByText("1".repeat(64))).toBeVisible();
    expect(keys.queryByText("4".repeat(64))).not.toBeInTheDocument();
  });

  it("shows a reader no signing keys, and asks for none", async () => {
    giveTeacher("m77.apps.read");
    const requests = vi.spyOn(globalThis, "fetch");
    show(TENANT.riverside, "teacher");
    await list("Apps");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    const urls = requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
    expect(urls.some((url) => url.includes("signing-keys"))).toBe(false);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the apps cannot be loaded", async () => {
    server.use(
      http.get("*/api/v1/mobile-app-profiles", () => new HttpResponse(null, { status: 500 })),
    );
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
