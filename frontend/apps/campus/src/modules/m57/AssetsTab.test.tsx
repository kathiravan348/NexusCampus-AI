import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/inventory";

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe("AssetsTab (M57)", () => {
  it("shows asset details and depreciation snapshots to a Riverside admin", async () => {
    const projector = mockDb.assets.find(
      (row) => row.tenantId === tenant && row.tag === "RV-PROJECTOR",
    )!;
    const goal = mockDb.assets.find((row) => row.tenantId === tenant && row.tag === "RV-GOAL")!;
    const depreciation = mockDb.assetDepreciations.find((row) => row.assetId === projector.id)!;

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Assets" }));

    const list = await screen.findByRole("list", { name: "Asset register" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const projectorCard = items.find((item) => within(item).queryByText(projector.name))!;
    expect(within(projectorCard).getByText(`Tag: ${projector.tag}`)).toBeInTheDocument();
    expect(within(projectorCard).getByText("IT equipment")).toBeInTheDocument();
    expect(within(projectorCard).getByText("In store")).toBeInTheDocument();
    expect(
      within(projectorCard).getByText(`Location: ${projector.locationText}`),
    ).toBeInTheDocument();
    expect(
      within(projectorCard).getByText(
        `Purchase cost: ${formatMoney(projector.purchaseCost, projector.currency, "en")}`,
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(projectorCard).getByRole("button", { name: "View details" }));
    expect(await within(projectorCard).findByText("Straight line")).toBeInTheDocument();
    expect(within(projectorCard).getByText("36 months")).toBeInTheDocument();

    const depList = await within(projectorCard).findByRole("list", { name: "Depreciation" });
    expect(
      within(depList).getByText(formatMoney(depreciation.accumulated, depreciation.currency, "en")),
    ).toBeInTheDocument();
    expect(
      within(depList).getByText(formatMoney(depreciation.bookValue, depreciation.currency, "en")),
    ).toBeInTheDocument();

    // Expanding a non-depreciating disposed asset shows its disposal date and empty depreciation state.
    const goalCard = items.find((item) => within(item).queryByText(goal.name))!;
    fireEvent.click(within(goalCard).getByRole("button", { name: "View details" }));
    expect(
      await within(goalCard).findByText("No depreciation recorded for this asset."),
    ).toBeInTheDocument();
    expect(await within(goalCard).findByText("Disposed on")).toBeInTheDocument();
  });

  it("uses the numbered custodian fallback without fetching staff directory when m47.staff.read is absent", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter((permission) => permission !== "m47.staff.read"),
        };
      }
    }

    const requestedUrls: string[] = [];
    const realFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      requestedUrls.push(requestUrl(input));
      return realFetch(input, init);
    });

    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Assets" }));

      const list = await screen.findByRole("list", { name: "Asset register" });
      expect(within(list).getByText("Custodian: Staff member 1")).toBeInTheDocument();
      expect(within(list).getByText("Custodian: Staff member 2")).toBeInTheDocument();
      expect(requestedUrls.some((url) => url.includes("/people"))).toBe(false);
      expect(requestedUrls.some((url) => url.includes("/asset-depreciations"))).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("shows the empty state when no assets are registered", async () => {
    for (let i = mockDb.assets.length - 1; i >= 0; i -= 1) {
      if (mockDb.assets[i]!.tenantId === tenant) {
        mockDb.assets.splice(i, 1);
      }
    }

    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Assets" }));

    expect(await screen.findByText("No assets registered yet.")).toBeInTheDocument();
  });
});
