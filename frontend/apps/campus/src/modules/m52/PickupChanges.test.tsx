import { render, screen, fireEvent } from "@testing-library/react";
import { vi, expect, it } from "vitest";
import { PickupChanges } from "./PickupChanges";
const mock = vi.hoisted(() => ({ online: true, save: vi.fn() }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => mock.online }));
vi.mock("@nexus/i18n", () => ({ useText: () => (k: string) => k }));
vi.mock("@nexus/services", () => ({
  useChangePickup: () => ({ mutate: mock.save }),
  useBusPickups: () => ({
    isFetchedAfterMount: true,
    data: {
      items: [
        {
          name: "Sam",
          route: "Blue",
          tripId: "one",
          learnerId: "two",
          requested: true,
          approved: true,
          bus: true,
          gate: false,
          boarded: true,
        },
      ],
      total: 1,
      pageSize: 25,
    },
  }),
}));
it("asks staff to call before handover and only sends an acknowledgement online", () => {
  const view = render(<PickupChanges desk="gate" />);
  expect(screen.getByRole("alert")).toHaveTextContent("m52.pickup.call");
  fireEvent.click(screen.getByRole("button"));
  expect(mock.save).toHaveBeenCalledWith({ tripId: "one", learnerId: "two" });
  mock.online = false;
  view.rerender(<PickupChanges desk="gate" />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("m52.pickup.call");
});
