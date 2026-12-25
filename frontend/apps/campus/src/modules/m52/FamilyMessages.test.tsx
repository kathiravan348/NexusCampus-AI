import { render, screen } from "@testing-library/react";
import { vi, it, expect } from "vitest";
import { FamilyMessages } from "./FamilyMessages";
const state = vi.hoisted(() => ({ online: true }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => state.online }));
vi.mock("../../app/TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "UTC" }),
}));
vi.mock("@nexus/i18n", () => ({
  useText: () => (k: string) => k,
  isPseudoLocale: () => false,
  formatDateTime: () => "08:00",
}));
vi.mock("@nexus/services", () => ({
  useBusMessages: () => ({
    isFetchedAfterMount: true,
    data: {
      pageSize: 20,
      total: 1,
      items: [{ id: "one", name: "Ari", event: "arrived", at: "2026-12-24T08:00:00Z" }],
    },
  }),
}));
it("hides the child timeline when disconnected", () => {
  const view = render(<FamilyMessages />);
  expect(screen.getByText("m52.family.arrived")).toBeVisible();
  state.online = false;
  view.rerender(<FamilyMessages />);
  expect(screen.queryByText("Ari")).toBeNull();
});
