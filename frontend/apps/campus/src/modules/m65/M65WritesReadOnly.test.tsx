import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/sports";
const T = { timeout: 5000 } as const;
const WRITE_BUTTONS =
  /add team|edit|set squad|add fixture|record result|add contribution|add session|record attendance|new fitness entry/i;

afterEach(() => {
  resetMockDb();
});

describe("M65 writes read-only and restricted fitness views (Sports & athletics)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M65")?.load();
  }, 20_000);

  it("shows read-only screens with no write controls for a guardian and a learner", async () => {
    const guardian = renderApp(route, {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
    });
    expect(await screen.findByRole("list", { name: "Teams" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Fitness" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Fixtures" }));
    await screen.findByRole("list", { name: "Fixtures" }, T);
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
    await screen.findByRole("list", { name: "Training" }, T);
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();
    guardian.unmount();

    renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    expect(await screen.findByRole("list", { name: "Teams" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Fitness" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Fixtures" }));
    await screen.findByRole("list", { name: "Fixtures" }, T);
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Training" }));
    await screen.findByRole("list", { name: "Training" }, T);
    expect(screen.queryByRole("button", { name: WRITE_BUTTONS })).not.toBeInTheDocument();
  });

  it("hides the Fitness tab and fitness controls for a sports manager without m65.fitness.record", async () => {
    for (const r of mockDb.roles) {
      if (r.tenantId === TENANT.northbridge) {
        r.permissions = r.permissions.filter((p) => p !== "m65.fitness.record");
      }
    }

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("button", { name: "Add team" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Fitness" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fitness/i })).not.toBeInTheDocument();
  });
});
