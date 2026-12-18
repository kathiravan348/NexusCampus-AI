import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/transport";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M52 writes read-only views (Transport)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M52")?.load();
  }, 20_000);

  it("shows read-only screens with no write controls for a guardian and a teacher", async () => {
    const writeNames =
      /add route|edit|add vehicle|assign driver|assign learner|start|end|cancel|send delay alert|record boarding scan|accept|reject/i;

    const { unmount } = renderApp(route, {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
    });
    expect(await screen.findByRole("tab", { name: "My children's stops" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: writeNames })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Trips" }));
    await screen.findByRole("list", { name: "Trips" }, T);
    expect(screen.queryByRole("button", { name: writeNames })).not.toBeInTheDocument();
    unmount();

    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("list", { name: "Routes" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: writeNames })).not.toBeInTheDocument();
  });
});
