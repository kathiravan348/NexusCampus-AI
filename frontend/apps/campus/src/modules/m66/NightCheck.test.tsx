import type { JourneyView, TripStayNight } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NightCheck } from "./NightCheck";

const mutateAsync = vi.fn().mockResolvedValue({ queued: true });
const sampleJourney: JourneyView = {
  tripId: "trip-1",
  tripTitle: "Hill Camp",
  tripStatus: "running",
  tripVersion: 1,
  leaderStaffProfileId: "rp-1",
  canPlan: true,
  canRecord: true,
  isLeader: true,
  planLocked: true,
  participants: [{ kind: "learner", refId: "lrn-1", name: "Mia Patel", roleLabel: null }],
  checkpoints: [
    {
      id: "cp-night-1",
      position: 100,
      kind: "night_check",
      name: "Night check 2026-12-21",
      place: "Hill Lodge",
      plannedAt: null,
      stayNight: "2026-12-21",
      expectedCount: 1,
      confirmedCount: 0,
      missingCount: 1,
      cleared: false,
      clearance: null,
      people: [
        {
          kind: "learner",
          refId: "lrn-1",
          name: "Mia Patel",
          roleLabel: null,
          status: "unmarked",
          recordedAt: null,
          recordedByStaffProfileId: null,
          recordedByName: null,
        },
      ],
    },
  ],
};

vi.mock("@nexus/services", () => ({
  useTripJourney: () => ({ data: sampleJourney }),
  useThisDeviceId: () => "dev-1",
  useRecordJourneyMark: () => ({ mutateAsync, isPending: false }),
  useTripJourneyExceptions: () => ({ data: undefined }),
  useRecordJourneyClearance: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => true }));
vi.mock("./journeyPending", () => ({
  personKey: (cpId: string, kind: string, refId: string) => `${cpId}:${kind}:${refId}`,
  usePendingJourneyWrites: () => ({ marks: [], clearances: [], movements: [] }),
  withPendingJourney: (view: JourneyView) => ({
    view,
    waiting: new Set(["cp-night-1:learner:lrn-1"]),
  }),
}));

const sampleNight: TripStayNight = {
  night: "2026-12-21",
  dutyStaff: [{ staffProfileId: "rp-1", name: "Elena Ruiz" }],
  hasDuty: true,
  canCheck: true,
  rooms: [
    {
      roomId: "room-1",
      stayPlace: "Hill Lodge",
      label: "Room 101",
      beds: 4,
      occupantKind: "learner",
      occupants: [{ personKind: "learner", personRefId: "lrn-1", name: "Mia Patel" }],
    },
  ],
  unassignedLearners: [],
  nightCheck: {
    checkpointId: "cp-night-1",
    kind: "night_check",
    expectedCount: 1,
    confirmedCount: 0,
    missingCount: 1,
    cleared: false,
    roomCounts: [],
    unassignedExpected: 0,
    unassignedConfirmed: 0,
  },
  morningCheck: null,
};

describe("NightCheck", () => {
  it("records an offline night check mark reusing the NEX-831 journey mark mutation", async () => {
    const onNotice = vi.fn();
    render(
      <I18nProvider locale="en">
        <NightCheck tripId="trip-1" night={sampleNight} onNotice={onNotice} />
      </I18nProvider>,
    );

    expect(screen.getByText("Hill Lodge · Room 101")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mark present" }));
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          tripId: "trip-1",
          checkpointId: "cp-night-1",
          personKind: "learner",
          personRefId: "lrn-1",
          status: "present",
          deviceId: "dev-1",
        }),
      ),
    );
    expect(onNotice).toHaveBeenCalledWith("m66.journey.markQueued");
  });

  it("lists people without a room, shows waiting marks and lets only staff on duty act", () => {
    const { rerender } = render(
      <I18nProvider locale="en">
        <NightCheck
          tripId="trip-1"
          night={{ ...sampleNight, rooms: [{ ...sampleNight.rooms[0]!, occupants: [] }] }}
          onNotice={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("No room yet")).toBeInTheDocument();
    expect(screen.getByText("Mia Patel")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear this check" })).toBeInTheDocument();

    rerender(
      <I18nProvider locale="en">
        <NightCheck
          tripId="trip-1"
          night={{ ...sampleNight, canCheck: false }}
          onNotice={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
