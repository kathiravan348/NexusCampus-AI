import { LEARNER, mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/internships";
const T = { timeout: 5000 } as const;

const ALL_WRITE_BUTTONS =
  /add internship|edit|start|complete|terminate|write week|approve|return|enter employer review|review summary/i;

const STAFF_WRITE_BUTTONS =
  /add internship|start|complete|terminate|approve|return|enter employer review|review summary/i;

function asNbRole(personId: string, role: "teacher" | "learner") {
  const nb = TENANT.northbridge;
  const user = mockDb.users.find((row) => row.tenantId === nb && row.personId === personId)!;
  user.status = "active";
  const template = mockDb.roleAssignments.find(
    (row) => row.tenantId === nb && row.roleId === roleId(nb, role),
  )!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...template, id: `m68-ro-${role}`, userId: user.id });
  return {
    tenantId: nb,
    userId: user.id,
    roleId: roleId(nb, role),
    labelKey: `m02.persona.${role}`,
  };
}

afterEach(() => {
  resetMockDb();
});

describe("M68 writes read-only and learner-scoped views (Internships & apprenticeships)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M68")?.load();
  }, 20_000);

  it("shows read-only screens with no write controls for a teacher (m68.internship.read only) and denies a guardian", async () => {
    const sofiaInternship = mockDb.internships.find((row) => row.hostName === "Cloudfern Labs")!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.id === sofiaInternship.mentorStaffProfileId,
    )!;
    const teacher = renderApp(route, { as: asNbRole(staff.personId, "teacher"), modules: MODULES });

    expect(await screen.findByRole("list", { name: "Internships" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
    await screen.findByRole("list", { name: "Logbook" }, T);
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    await screen.findByRole("list", { name: "Reviews" }, T);
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
    await screen.findByRole("list", { name: "AI summaries" }, T);
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();
    teacher.unmount();

    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();
  });

  it("shows logbook write controls only for a learner (no internship, approve, review or summary controls)", async () => {
    const sofiaLearner = mockDb.learners.find((row) => row.id === LEARNER.nbSofia)!;
    renderApp(route, { as: asNbRole(sofiaLearner.personId, "learner"), modules: MODULES });

    expect(await screen.findByRole("list", { name: "Internships" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Logbook" }));
    await screen.findByRole("list", { name: "Logbook" }, T);
    expect(await screen.findByRole("button", { name: "Write week" }, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: STAFF_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    await screen.findByRole("list", { name: "Reviews" }, T);
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI summaries" }));
    expect(await screen.findByText("No summaries to show", {}, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: ALL_WRITE_BUTTONS })).not.toBeInTheDocument();
  });
});
