import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TripStudentLeader } from "./TripStudentLeader";

const mock = vi.hoisted(() => ({
  mutateAsync: vi.fn().mockResolvedValue({ queued: false }),
}));
vi.mock("@nexus/i18n", () => ({ useText: () => (k: string) => k }));
vi.mock("@nexus/services", () => ({
  useStudentBusList: (_tripId: string, busId: string) =>
    busId === "bus-1"
      ? {
          isError: false,
          data: {
            tripId: "trip-1",
            tripVersion: 1,
            busId: "bus-1",
            busLabel: "Bus A",
            checkpoints: [{ id: "cp-1", name: "Leave", kind: "departure" }],
            riders: [{ learnerId: "lrn-1", name: "Mia", events: [] }],
          },
        }
      : { isError: true, data: undefined },
  useProposeStudentLeaderMark: () => ({ isPending: false, mutateAsync: mock.mutateAsync }),
}));

it("shows rider names and boarded/got_off actions for an active student leader and hides when 404", async () => {
  const { container, rerender } = render(
    <TripStudentLeader tripId="trip-1" busId="missing-bus" onNotice={() => undefined} />,
  );
  expect(container.textContent).toBe("");

  rerender(<TripStudentLeader tripId="trip-1" busId="bus-1" onNotice={() => undefined} />);
  expect(screen.getByText(/Bus A/)).toBeVisible();
  expect(screen.getByText("Mia")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "m66.groups.event.boarded" }));
  expect(mock.mutateAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      tripId: "trip-1",
      busId: "bus-1",
      checkpointId: "cp-1",
      riderLearnerId: "lrn-1",
      event: "boarded",
    }),
  );
});
