import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { TransferList } from "./TransferList";
const mock = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => false }));
vi.mock("@nexus/i18n", () => ({ useText: () => (k: string) => k }));
vi.mock("@nexus/services", () => ({
  useBusManifest: () => ({
    data: {
      original: "OLD1",
      replacement: "BUS2",
      choices: [],
      riders: [{ id: "rider", name: "Mira", transferred: false }],
    },
  }),
  useReplaceBus: () => ({}),
  useConfirmTransfer: () => ({ mutate: mock.save }),
}));
it("keeps both vehicles visible and confirms a single missing rider offline", () => {
  render(<TransferList id="a" />);
  expect(screen.getByText(/OLD1/)).toBeVisible();
  expect(screen.getByText(/BUS2/)).toBeVisible();
  fireEvent.click(screen.getByRole("button"));
  expect(mock.save.mock.calls[0]?.[0]).toMatchObject({ tripId: "a", learnerId: "rider" });
});
