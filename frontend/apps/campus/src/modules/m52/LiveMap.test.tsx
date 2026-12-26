import type { LiveBus } from "@nexus/contracts";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { LiveMap } from "./LiveMap";
import type { MapPoint } from "./StopMap";

const mock = vi.hoisted(() => ({
  online: true,
  manage: true,
  query: { isError: false, data: undefined as { items: unknown[] } | undefined },
  points: [] as unknown[],
}));
vi.mock("@nexus/i18n", () => ({
  useText: () => (key: string, values?: object) =>
    values ? `${key} ${Object.values(values).join(" ")}` : key,
}));
vi.mock("@nexus/services", () => ({ useBusMap: () => mock.query }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => mock.online }));
vi.mock("./actionError", () => ({ useM52Permission: () => mock.manage }));
vi.mock("./RoutesTab", () => ({ card: "" }));
vi.mock("./useBusTime", () => ({ useBusTime: () => (value: string) => value }));
vi.mock("./StopMap", () => ({
  StopMap: ({ points }: { points: MapPoint[] }) => {
    mock.points = points;
    return null;
  },
}));

const place = { latitude: 1, longitude: 2 };
const bus: LiveBus = {
  tripId: "t1",
  route: "North",
  plate: "AB 01",
  at: "08:01",
  ...place,
  silent: false,
  delayMinutes: 12,
  late: true,
  stops: [
    { id: "a", name: "Gate", ...place, scheduled: "07:50", arrival: null, passed: true },
    { id: "b", name: "Park", ...place, scheduled: "08:00", arrival: "08:12", passed: false },
    { id: "c", name: "Mill", ...place, scheduled: "08:20", arrival: null, passed: false },
  ],
};
const quiet: LiveBus = {
  ...bus,
  tripId: "t2",
  route: "South",
  plate: "AB 02",
  at: null,
  latitude: null,
  longitude: null,
  silent: true,
  delayMinutes: null,
  late: false,
};
const marks = () => (mock.points as MapPoint[]).map((point) => point.mark);
beforeEach(() => {
  Object.assign(mock, { online: true, manage: true, points: [] });
  mock.query = { isError: false, data: { items: [bus, quiet] } };
});

it("warns managers about late and silent buses and shows one bus's stops on request", () => {
  render(<LiveMap />);
  expect(screen.getByText("m52.live.attention 2")).toBeVisible();
  expect(screen.getByText(/m52.live.lateHelp 12/)).toBeVisible();
  expect(screen.getByText(/m52.live.silentHelp/)).toBeVisible();
  expect(screen.getByText("m52.live.neverSeen")).toBeVisible();
  expect(marks()).toEqual(["01"]);
  fireEvent.click(screen.getByText("m52.live.choose AB 01"));
  expect(marks()).toEqual(["1", "2", "3", "01"]);
});

it("shows a family its bus with passed, expected and planned times, without the office warnings", () => {
  mock.manage = false;
  mock.query.data = { items: [bus] };
  render(<LiveMap />);
  expect(screen.queryByText(/m52.live.attention/)).toBeNull();
  expect(screen.getByText("m52.live.lastSeen 08:01")).toBeVisible();
  for (const text of ["passed", "expected 08:12", "planned 08:20"])
    expect(screen.getByText(`m52.live.${text}`)).toBeVisible();
  expect(marks()).toEqual(["1", "2", "3", "01"]);
});

it("keeps the last positions when a refresh fails, and shows none offline", () => {
  mock.query.isError = true;
  const view = render(<LiveMap />);
  expect(screen.getByText("m52.live.stale")).toBeVisible();
  expect(screen.getByText("m52.live.lastSeen 08:01")).toBeVisible();
  mock.online = false;
  view.rerender(<LiveMap />);
  expect(screen.getByRole("status")).toHaveTextContent("m52.live.offline");
  expect(screen.queryByText(/AB 01/)).toBeNull();
});
