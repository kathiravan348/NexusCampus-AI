import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhoneSharing } from "./PhoneSharing";

const option = { tripId: "t", vehicleId: "v", route: "North", source: "driver", available: true };
const mock = vi.hoisted(() => ({ send: vi.fn(), refetch: vi.fn(), items: [] as unknown[] }));
vi.mock("@nexus/i18n", () => ({ useText: () => (key: string) => key }));
vi.mock("@nexus/services", () => ({
  ApiRequestError: class extends Error {},
  usePositionPhones: () => ({
    query: { data: { items: mock.items }, refetch: mock.refetch },
    send: { mutateAsync: mock.send },
  }),
}));
const locate = vi.fn();

const round = () => act(() => vi.advanceTimersByTimeAsync(15_000));
beforeEach(() => {
  vi.useFakeTimers();
  mock.items = [option];
  mock.send.mockReset().mockResolvedValue({ accepted: true });
  mock.refetch.mockReset().mockImplementation(async () => ({ data: { items: mock.items } }));
  locate.mockReset().mockImplementation((done: PositionCallback) =>
    done({
      coords: { latitude: 10, longitude: 76, speed: 10 },
      timestamp: Date.now(),
    } as GeolocationPosition),
  );
  vi.stubGlobal("navigator", { onLine: true, geolocation: { getCurrentPosition: locate } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const start = () =>
  act(async () => {
    fireEvent.click(screen.getByText("m52.phone.start.driver"));
  });

it("asks for the position only after the person starts, and stops when they say so", async () => {
  render(<PhoneSharing />);
  await round();
  expect(locate).not.toHaveBeenCalled();
  await start();
  expect(screen.getByText("m52.phone.on")).toBeVisible();
  expect(mock.send.mock.calls[0]?.[0]).toMatchObject({
    tripId: "t",
    source: "driver",
    speedKph: 36,
  });
  await round();
  expect(mock.send).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("m52.phone.stop"));
  await round();
  expect(mock.send).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("m52.phone.on")).toBeNull();
});

it("reads no position while the main source works, and stops when the trip ends", async () => {
  mock.items = [{ ...option, available: false }];
  render(<PhoneSharing />);
  await start();
  expect(screen.getByText("m52.phone.standby")).toBeVisible();
  expect(locate).not.toHaveBeenCalled();
  mock.items = [option];
  await round();
  expect(mock.send).toHaveBeenCalledTimes(1);
  mock.items = [];
  await round();
  expect(mock.send).toHaveBeenCalledTimes(1);
  expect(screen.getByText("m52.phone.ended")).toBeVisible();
});

it("stops when the screen is left or the browser refuses the location", async () => {
  const view = render(<PhoneSharing />);
  await start();
  view.unmount();
  await round();
  expect(mock.send).toHaveBeenCalledTimes(1);
  locate.mockImplementation((_done: unknown, fail: (e: unknown) => void) => fail({ code: 1 }));
  render(<PhoneSharing />);
  await start();
  expect(screen.getByText("m52.phone.denied")).toBeVisible();
});
