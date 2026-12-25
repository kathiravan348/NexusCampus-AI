import { INSTITUTION, mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const SCHOOL = INSTITUTION.riversideSchool;

it("signs a launch step, takes it back, and waits for a first record", async () => {
  mockDb.attendanceSessions = mockDb.attendanceSessions.filter(
    (row) => row.institutionId !== SCHOOL,
  );
  renderApp("/setup", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
  expect(await screen.findByRole("heading", { name: "Launch checklist" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign off: First roll call" })).toBeDisabled();
  expect(screen.getByText("Nothing recorded yet")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Sign off: Staff are trained" }));
  expect(await screen.findByText(/^Signed off on /)).toBeInTheDocument();
  expect(mockDb.launchSignoffs[SCHOOL]).toHaveProperty("training");
  expect(mockDb.auditEvents.at(-1)?.action).toBe("m01.launch.signed");

  fireEvent.click(await screen.findByRole("button", { name: "Take back: Staff are trained" }));
  await waitFor(() => expect(mockDb.launchSignoffs[SCHOOL]).toEqual({}));
  expect(
    await screen.findByRole("button", { name: "Sign off: Staff are trained" }),
  ).toBeInTheDocument();
});
