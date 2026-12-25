import type { TripStaysView } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TripRoomDialog } from "./TripRoomDialog";

const mutateAsync = vi.fn().mockResolvedValue({});

vi.mock("@nexus/services", () => ({
  useSaveStaysPlan: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("../../app/RouteGuard", () => ({
  useOnline: () => true,
}));

const sampleView: TripStaysView = {
  tripId: "trip-1",
  tripVersion: 1,
  overnight: true,
  timeZone: "Asia/Kolkata",
  canManage: true,
  rooms: [],
  nights: [
    {
      night: "2026-12-21",
      dutyStaff: [],
      hasDuty: false,
      canCheck: true,
      rooms: [],
      unassignedLearners: [],
      nightCheck: null,
      morningCheck: null,
    },
  ],
  nightsWithoutDuty: ["2026-12-21"],
  uncheckedCount: 2,
  changeReasons: ["rebalance", "supervision", "maintenance", "family_request", "other"],
};

describe("TripRoomDialog", () => {
  it("submits rooms and night duty staff", async () => {
    const onNotice = vi.fn();
    render(
      <I18nProvider locale="en">
        <TripRoomDialog
          view={sampleView}
          staffOptions={[{ id: "rp-1", label: "Elena Ruiz" }]}
          onNotice={onNotice}
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Set up rooms and duty" }));
    fireEvent.change(screen.getByLabelText(/Stay place 1/), { target: { value: "Hill Lodge" } });
    fireEvent.change(screen.getByLabelText(/Room 1/), { target: { value: "Room 101" } });
    fireEvent.click(screen.getByLabelText("Elena Ruiz"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        tripVersion: 1,
        rooms: [{ stayPlace: "Hill Lodge", label: "Room 101", beds: 4, occupantKind: "learner" }],
        duties: [{ night: "2026-12-21", staffProfileIds: ["rp-1"] }],
      }),
    );
    expect(onNotice).toHaveBeenCalledWith("m66.stays.planSaved");
  });
});
