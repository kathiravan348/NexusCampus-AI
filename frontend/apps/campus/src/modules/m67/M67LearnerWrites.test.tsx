import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/placement";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
});

describe("M67 learner writes and read-only access", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M67")?.load();
  }, 20_000);

  it("lets a Northbridge learner withdraw an own application, accept an own offer and request a résumé review, with no manager or match controls", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
      await screen.findByRole("list", { name: "Drives" }, T);

      // No manager controls on Drives.
      expect(
        screen.queryByRole("button", {
          name: /add recruiter|add drive|edit|block|open drive|close drive|complete drive/i,
        }),
      ).not.toBeInTheDocument();

      // Applications tab: accept own offered offer, withdraw own active application, no manager controls.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
      const appList = await screen.findByRole("list", { name: "Applications" }, T);
      expect(
        within(appList).queryByRole("button", {
          name: /shortlist|advance|selected|not selected|make offer|revoke/i,
        }),
      ).not.toBeInTheDocument();

      const gradApp = (
        await within(appList).findByText("Graduate technology drive", {}, T)
      ).closest("li")!;
      fireEvent.click(within(gradApp).getByRole("button", { name: "Show offers" }));
      const offerList = await within(gradApp).findByRole("list", { name: "Offers" }, T);
      fireEvent.click(await within(offerList).findByRole("button", { name: "Accept" }, T));
      const acceptDialog = await screen.findByRole("dialog", { name: "Accept offer" }, T);
      fireEvent.click(within(acceptDialog).getByRole("button", { name: "Accept" }));
      expect(await screen.findByText("Offer accepted", {}, T)).toBeVisible();
      await waitFor(
        () =>
          expect(
            within(offerList).queryByRole("button", { name: "Accept" }),
          ).not.toBeInTheDocument(),
        T,
      );

      // Withdraw the other active application.
      const withdrawBtn = await within(appList).findByRole("button", { name: "Withdraw" }, T);
      fireEvent.click(withdrawBtn);
      const withdrawDialog = await screen.findByRole("dialog", { name: "Withdraw application" }, T);
      fireEvent.click(within(withdrawDialog).getByRole("button", { name: "Withdraw" }));
      expect(await screen.findByText("Application withdrawn", {}, T)).toBeVisible();

      // AI advice tab: ask for a résumé review; no match decision controls; offline disables button.
      fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
      const reviewBtn = await screen.findByRole("button", { name: "Ask for a résumé review" }, T);
      expect(
        screen.queryByRole("button", { name: /show to learner|dismiss/i }),
      ).not.toBeInTheDocument();

      fireEvent.click(reviewBtn);
      const reviewDialog = await screen.findByRole(
        "dialog",
        { name: "Ask for a résumé review" },
        T,
      );
      fireEvent.click(
        within(reviewDialog).getByRole("button", { name: "Ask for a résumé review" }),
      );
      expect(await screen.findByText("Résumé review requested", {}, T)).toBeVisible();

      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Ask for a résumé review" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
      setOnline(online, true);
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("shows no write controls across all tabs to a teacher holding m67.placement.read only", async () => {
    const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
    teacherRole.permissions = [
      ...teacherRole.permissions.filter((p) => !p.startsWith("m67.")),
      "m67.placement.read",
    ];
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await screen.findByRole("list", { name: "Drives" }, T);
    const forbiddenPattern =
      /add recruiter|add drive|edit|block|open drive|close drive|complete drive|shortlist|advance|selected|make offer|revoke|withdraw|accept|decline|add session|ask for a résumé review|show to learner|dismiss/i;
    expect(screen.queryByRole("button", { name: forbiddenPattern })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Applications" }));
    await screen.findByRole("heading", { name: "Applications", level: 2 }, T);
    expect(screen.queryByRole("button", { name: forbiddenPattern })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Guidance" }));
    await screen.findByRole("heading", { name: "Guidance", level: 2 }, T);
    expect(screen.queryByRole("button", { name: forbiddenPattern })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI advice" }));
    await screen.findByRole("heading", { name: "Résumé reviews", level: 2 }, T);
    expect(screen.queryByRole("button", { name: forbiddenPattern })).not.toBeInTheDocument();
  });
});
