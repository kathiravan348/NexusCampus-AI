import { mockDb, TENANT } from "@nexus/mocks";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { persona, renderApp } from "../test/renderApp";
import { MODULES } from "./modules";

const home = (role: string) =>
  renderApp("/", { as: persona(TENANT.riverside, role), modules: MODULES });

describe("CameraNotice", () => {
  it.each(["guardian", "learner", "teacher"])("tells a %s where cameras are", async (role) => {
    home(role);
    const notice = within(await screen.findByRole("region", { name: "Cameras are in use" }));
    expect(notice.getAllByRole("listitem")[0]).toHaveTextContent(/entrances, corridors/);
    expect(notice.queryByText(/Main gate|Room 101/)).not.toBeInTheDocument();
  });

  it("says nothing when the school has no camera in use", async () => {
    mockDb.cameras = mockDb.cameras.map((row) => ({ ...row, active: false }));
    home("guardian");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "Cameras are in use" })).not.toBeInTheDocument();
  });
});
