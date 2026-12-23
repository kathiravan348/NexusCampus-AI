import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const FRAME = "/api/v1/extension-frames/nxf1.abc.def/";
const NAME = "Open Demo Timetable Widgets";

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

const show = (role: "admin" | "teacher" = "admin") =>
  renderApp("/marketplace", { as: persona(TENANT.riverside, role), modules: MODULES });

async function openFrame() {
  server.use(
    http.get("*/api/v1/extension-installs/:id/frame", () =>
      HttpResponse.json({ url: FRAME, expiresAt: "2026-12-23T12:00:00Z" }),
    ),
    http.get(`*${FRAME}`, () => HttpResponse.html("<!doctype html>")),
  );
  show();
  fireEvent.click(await screen.findByRole("button", { name: NAME }, T));
  const frame = await screen.findByTitle<HTMLIFrameElement>("Demo Timetable Widgets", {}, T);
  const from = frame.contentWindow!;
  const answers = vi.spyOn(from, "postMessage").mockImplementation(() => undefined);
  const say = (data: unknown, origin = window.location.origin, source: Window = from) =>
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data, origin, source }));
    });
  return { frame, answers, say };
}

describe("Opening an extension (M76, D295)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M76")?.load();
  }, 20_000);

  it("reads for the extension, marked as its own reading", async () => {
    const heads: (string | null)[] = [];
    const { frame, answers, say } = await openFrame();
    server.use(
      http.get("*/api/v1/tenant", ({ request }) => {
        heads.push(request.headers.get("X-Nexus-Extension"), new URL(request.url).search);
        return HttpResponse.json({ name: "Riverside" });
      }),
      http.get("*/api/v1/users", () =>
        HttpResponse.json({ error: { code: "forbidden", message: "no" } }, { status: 403 }),
      ),
    );
    expect(frame).toHaveAttribute("src", FRAME);
    say({ nexus: 1, id: 1, type: "get", path: "/tenant", query: { a: "b c" } });
    await waitFor(() =>
      expect(answers).toHaveBeenCalledWith(
        { nexus: 1, id: 1, data: { name: "Riverside" } },
        window.location.origin,
      ),
    );
    const install = mockDb.extensionInstalls.find(
      (row) => row.tenantId === TENANT.riverside && row.status === "installed",
    )!;
    expect(heads).toEqual([install.id, "?a=b+c"]);
    say({ nexus: 1, id: 2, type: "get", path: "/users" });
    await waitFor(() =>
      expect(answers).toHaveBeenCalledWith(
        { nexus: 1, id: 2, error: { code: "forbidden", status: 403 } },
        window.location.origin,
      ),
    );
    say({ nexus: 1, id: 3, type: "context" });
    expect(answers).toHaveBeenLastCalledWith(
      { nexus: 1, id: 3, data: { locale: "en-GB", direction: "ltr" } },
      window.location.origin,
    );
    say({ nexus: 1, id: 4, type: "get", path: "/../secret" });
    expect(answers).toHaveBeenLastCalledWith(
      { nexus: 1, id: 4, error: { code: "invalid_request", status: 400 } },
      window.location.origin,
    );
  });

  it("answers nobody but its own frame", async () => {
    const { answers, say } = await openFrame();
    const context = { nexus: 1, id: 1, type: "context" };
    say(context, "https://example.test");
    say(context, "null");
    say(context, window.location.origin, window);
    expect(answers).not.toHaveBeenCalled();
  });

  it("says so when an extension cannot be opened", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: NAME }, T));
    expect(
      await screen.findByText("This extension can't be opened right now.", {}, T),
    ).toBeVisible();
    expect(screen.queryByTitle("Demo Timetable Widgets")).toBeNull();
  });

  it("offers it to a reader who cannot install", async () => {
    const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
    role.permissions = [
      ...role.permissions.filter((code) => !code.startsWith("m76.")),
      "m76.marketplace.read",
    ];
    show("teacher");
    expect(await screen.findByRole("button", { name: NAME }, T)).toBeVisible();
    expect(screen.getAllByRole("button", { name: /^Open Demo/ })).toHaveLength(1);
  });
});
