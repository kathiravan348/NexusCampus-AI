import { mockDb, roleId, TENANT, USER } from "@nexus/mocks";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/teaching/live";

it("schedules as the host, keeps the draft private, and shows the published summary to the enrolled learner", async () => {
  const teacher = { ...persona(tenant, "teacher"), userId: USER.rvAmira };
  const learner = persona(tenant, "learner");
  const staffPerson = mockDb.users.find((u) => u.id === teacher.userId)!.personId;
  const staff = mockDb.roleProfiles.find(
    (p) => p.tenantId === tenant && p.personId === staffPerson && p.kind === "staff",
  )!;
  const learnerPerson = mockDb.users.find((u) => u.id === learner.userId)!.personId;
  const pupil = mockDb.learners.find((l) => l.tenantId === tenant && l.personId === learnerPerson)!;
  const summary = mockDb.liveSummaries.find((s) => s.tenantId === tenant)!;
  const session = mockDb.liveSessions.find((s) => s.id === summary.sessionId)!;
  const space = mockDb.courseSpaces.find((s) => s.id === session.courseSpaceId)!;
  if (!space.staffProfileIds.includes(staff.id)) space.staffProfileIds.push(staff.id);
  const enrolment = mockDb.enrolments.find(
    (e) => e.tenantId === tenant && e.classGroupId && space.classGroupIds.includes(e.classGroupId),
  )!;
  if (
    !mockDb.enrolments.some(
      (e) => e.learnerId === pupil.id && e.classGroupId === enrolment.classGroupId,
    )
  )
    mockDb.enrolments.push({ ...enrolment, id: "enr-live-self", learnerId: pupil.id });
  mockDb.roles
    .find((r) => r.id === roleId(tenant, "learner"))!
    .permissions.push("m36.live.read", "m30.course.read");
  mockDb.roles
    .find((r) => r.id === roleId(tenant, "teacher"))!
    .permissions.push("m36.live.host", "m36.live.read", "m30.course.read");
  const ai = mockDb.aiSettings.find((s) => s.tenantId === tenant)!;
  ai.enabled = true;
  ai.modules["M36"] = true;
  ai.blockedModules = ai.blockedModules.filter((m) => m !== "M36");
  summary.status = "draft";
  summary.publishedAt = null;
  summary.publishedByStaffProfileId = null;
  const title = "Tuesday revision workshop";
  const spies = (["log", "debug", "info", "warn", "error", "trace", "dir", "table"] as const).map(
    (k) => vi.spyOn(console, k),
  );
  try {
    const first = renderApp(route, { as: learner, modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: session.title }));
    expect(await screen.findByText("No summary yet")).toBeInTheDocument();
    expect(screen.queryByText(summary.summary)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    first.unmount();

    const second = renderApp(route, { as: teacher, modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: "Schedule a session" }));
    fireEvent.change(await screen.findByLabelText("Session title"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("Course space"), { target: { value: space.id } });
    const year = new Date().getFullYear() + 1;
    fireEvent.change(screen.getByLabelText("Start time"), {
      target: { value: year + "-06-01T09:00" },
    });
    fireEvent.change(screen.getByLabelText("End time"), {
      target: { value: year + "-06-01T10:00" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Record this session" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Suggest attendance from participation" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(await screen.findByRole("button", { name: title })).toBeInTheDocument();
    expect(mockDb.liveSessions.find((s) => s.title === title)).toMatchObject({
      hostStaffProfileIds: [staff.id],
      courseSpaceId: space.id,
      recordingEnabled: true,
      attendanceFromJoins: true,
    });
    fireEvent.click(screen.getByRole("button", { name: session.title }));
    expect(await screen.findByText("AI generated")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Published")).toBeInTheDocument();
    second.unmount();

    renderApp(route, { as: learner, modules: MODULES });
    const open = await screen.findByRole("button", { name: session.title });
    expect(screen.queryByRole("button", { name: "Schedule a session" })).not.toBeInTheDocument();
    fireEvent.click(open);
    expect(await screen.findByText(summary.summary)).toBeInTheDocument();
    expect(screen.getByText("AI generated")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    for (const spy of spies) {
      const calls = JSON.stringify(spy.mock.calls);
      for (const secret of [session.title, title, summary.summary])
        expect(calls).not.toContain(secret);
    }
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
