import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { StopMap, type MapPoint } from "./StopMap";

const mock = vi.hoisted(() => ({
  installed: vi.fn(),
  click: undefined as undefined | ((event: unknown) => void),
  removed: vi.fn(),
}));
vi.mock("@nexus/i18n", () => ({ useText: () => (key: string) => key, getDirection: () => "ltr" }));
vi.mock("../../app/TenantRuntime", () => ({ useRuntime: () => ({ locale: "en" }) }));
vi.mock("./mapData", async (load) => ({
  ...(await load<typeof import("./mapData")>()),
  mapInstalled: mock.installed,
}));
vi.mock("pmtiles", () => ({
  PMTiles: class {
    getHeader = async () => ({ centerLon: 1, centerLat: 2, centerZoom: 10 });
  },
}));
vi.mock("./mapLibrary", () => ({
  Map: class {
    constructor(private readonly options: { container: HTMLElement }) {}
    box = () => this.options.container;
    addControl = vi.fn();
    fitBounds = vi.fn();
    remove = mock.removed;
    on = (_name: string, run: (event: unknown) => void) => {
      mock.click = run;
    };
  },
  NavigationControl: class {},
  Marker: class {
    constructor(private readonly options: { element: HTMLElement }) {}
    setLngLat = () => this;
    addTo = (map: { box: () => HTMLElement }) => {
      map.box().append(this.options.element);
      return this;
    };
    remove = () => this.options.element.remove();
  },
}));
const points: MapPoint[] = [
  { id: "a", name: "Market", mark: "1", tone: "chosen", latitude: 12, longitude: 77 },
];
beforeEach(() => {
  mock.removed.mockReset();
  mock.installed.mockReset().mockResolvedValue(true);
});

it("shows named stops, passes on a chosen place and always credits OpenStreetMap", async () => {
  const pick = vi.fn();
  const view = render(<StopMap label="Stops" points={points} onPick={pick} />);
  expect(await screen.findByRole("img", { name: "Market" })).toHaveTextContent("1");
  expect(screen.getByRole("link", { name: "m52.map.credit" })).toBeVisible();
  act(() => mock.click?.({ lngLat: { wrap: () => ({ lng: 77.12345678, lat: 12.5 }) } }));
  expect(pick).toHaveBeenCalledWith({ latitude: 12.5, longitude: 77.123457 });
  view.rerender(<StopMap label="Stops" points={[]} onPick={pick} />);
  await waitFor(() => expect(screen.queryByRole("img", { name: "Market" })).toBeNull());
  view.unmount();
  expect(mock.removed).toHaveBeenCalledTimes(1);
});

it("says so when this installation has no map data", async () => {
  mock.installed.mockResolvedValue(false);
  render(<StopMap label="Stops" points={points} />);
  expect(await screen.findByText("m52.map.none")).toBeVisible();
});
