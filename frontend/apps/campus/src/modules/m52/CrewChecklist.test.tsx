import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { CrewChecklist } from "./CrewChecklist";
vi.mock("@nexus/i18n", () => ({ useText: () => (key: string) => key }));
vi.mock("../../app/RouteGuard", () => ({ useOnline: () => false }));
vi.mock("@nexus/services", () => ({
  useChecklist: () => ({ isPending: false }),
  useDispatch: () => ({}),
}));
it("keeps the call link and checklist offline without promising SOS delivery", () => {
  render(
    <CrewChecklist
      trip={{
        id: "t",
        vehicleId: "v",
        route: "Test",
        stops: ["First", "Second"],
        dispatchPhone: "+12025550100",
        date: "2026-12-25",
        running: false,
        riders: [],
      }}
    />,
  );
  expect(screen.getByRole("link")).toHaveAttribute("href", "tel:+12025550100");
  expect(screen.getByText("m52.crew.sos")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("m52.crew.doors"));
  expect(screen.getByLabelText("m52.crew.doors")).toBeChecked();
});
