import type { RouteStop, VehiclePosition } from "@nexus/contracts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TripReplay } from "./TripReplay";

const mock = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@nexus/i18n", () => ({
  useText: () => (key: string, values?: object) =>
    values ? `${key} ${Object.values(values).join(" ")}` : key,
}));
vi.mock("@nexus/services", () => ({ useTripPath: mock.load }));
vi.mock("../m49/StaffPicker", () => ({ TimeQueryState: () => null }));
vi.mock("./useBusTime", () => ({ useBusTime: () => (value: string) => value }));
vi.mock("./StopMap", () => ({ StopMap: () => null }));

const stop = (id: string, latitude: number): RouteStop => ({
  id,
  name: id,
  order: 1,
  scheduledTime: "08:00",
  latitude,
  longitude: latitude,
});
const at = (time: string, latitude: number): VehiclePosition => ({
  tripId: "t",
  vehicleId: "v",
  at: time,
  latitude,
  longitude: latitude,
  speedKph: null,
});
beforeEach(() => {
  vi.useFakeTimers();
  mock.load.mockReset().mockReturnValue({ data: [at("1", 1), at("2", 2), at("3", 2)] });
});
afterEach(() => vi.useRealTimers());
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("loads a trip only when asked, plays it to the end and can start again", async () => {
  render(<TripReplay tripId="t" stops={[stop("West", 1), stop("East", 2), stop("Unset", 0)]} />);
  expect(mock.load).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("m52.replay.show"));
  expect(screen.getByText("1 · m52.trip.nearStop West")).toBeVisible();
  fireEvent.click(screen.getByText("m52.replay.play"));
  await later(500);
  expect(screen.getByRole("slider")).toHaveAttribute(
    "aria-valuetext",
    "2 · m52.trip.nearStop East",
  );
  await later(2000);
  expect(screen.getByRole("slider")).toHaveValue("2");
  fireEvent.click(screen.getByText("m52.replay.play"));
  expect(screen.getByRole("slider")).toHaveValue("0");
  fireEvent.change(screen.getByRole("slider"), { target: { value: "1" } });
  await later(2000);
  expect(screen.getByRole("slider")).toHaveValue("1");
});

it("says so when a trip has no positions", () => {
  mock.load.mockReturnValue({ data: [] });
  render(<TripReplay tripId="t" stops={[]} />);
  fireEvent.click(screen.getByText("m52.replay.show"));
  expect(screen.getByText("m52.trip.noPositions")).toBeVisible();
});
