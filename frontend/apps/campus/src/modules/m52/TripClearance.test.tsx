import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { TripClearance } from "./TripClearance";
const mock = vi.hoisted(() => ({ rows: ["Rider"], save: vi.fn() }));
vi.mock("@nexus/i18n", () => ({ useText: () => (key: string) => key }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => true }));
vi.mock("@nexus/services", () => ({
  useClearance: () => ({ data: { remaining: mock.rows, scanCount: 4, cleared: false } }),
  useInspectBus: () => ({ mutate: mock.save }),
}));
it("requires an empty list and an explicit inspection", () => {
  const view = render(<TripClearance id="trip" completed />);
  expect(screen.getByText("Rider")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  mock.rows = [];
  view.rerender(<TripClearance id="trip" completed />);
  fireEvent.click(screen.getByRole("button"));
  expect(mock.save).toHaveBeenCalledWith(
    expect.objectContaining({ tripId: "trip", scanCount: 4, inspectedEmpty: true }),
  );
});
