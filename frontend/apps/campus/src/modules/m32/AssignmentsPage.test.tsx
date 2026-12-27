import { AssignmentSchema } from "@nexus/contracts";
import { CAMPUS, TENANT, USER, mockDb } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { LOCALE_STORAGE_KEY } from "../../app/TenantRuntime";
import { persona, renderApp } from "../../test/renderApp";

const route = "/teaching/assignments";
const tenant = TENANT.riverside;

function workForLearner() {
  const who = persona(tenant, "learner");
  const user = mockDb.users.find((u) => u.id === who.userId)!;
  const learner = mockDb.learners.find((l) => l.personId === user.personId)!;
  const returned = mockDb.assignmentSubmissions.find(
    (s) => s.tenantId === tenant && s.status === "returned",
  )!;
  const seed = mockDb.assignments.find((a) => a.id === returned.assignmentId)!;
  const space = mockDb.courseSpaces.find((s) => s.id === seed.courseSpaceId)!;
  const roster = mockDb.enrolments.filter(
    (e) =>
      e.tenantId === tenant &&
      e.status === "active" &&
      e.classGroupId !== null &&
      space.classGroupIds.includes(e.classGroupId) &&
      (space.academicYearId === null || e.academicYearId === space.academicYearId),
  );
  if (!roster.some((e) => e.learnerId === learner.id)) {
    const enrolment = roster[0];
    if (!enrolment) throw new Error("Missing active enrollment in the writing task's course");
    mockDb.enrolments.push({ ...enrolment, id: "enr-rv-writing-task", learnerId: learner.id });
  }
  const assignment = AssignmentSchema.parse({
    ...seed,
    id: "assignment-rv-homework",
    title: "Riverside writing task",
    status: "published",
    submissionKinds: ["text", "link", "file"],
    instructions: "<b>Explain your method.</b>",
    peerReview: null,
    openAt: "2020-01-01T00:00:00Z",
    dueAt: "2099-02-01T00:00:00Z",
    lateUntil: null,
  });
  mockDb.assignments.push(assignment);
  return { who, assignment };
}

describe("Assignments", () => {
  it("filters the list, saves a draft, and submits the same attempt", async () => {
    const { who, assignment } = workForLearner();
    renderApp(route, { as: who, modules: MODULES });
    const link = await screen.findByRole("link", { name: assignment.title });
    expect(await screen.findByTestId("last-synced")).toBeVisible();
    const filter = screen.getByLabelText("Filter by status");
    fireEvent.change(filter, { target: { value: "closed" } });
    await waitFor(() => expect(link).not.toBeInTheDocument());
    fireEvent.change(filter, { target: { value: "all" } });
    fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
    expect(await screen.findByText("<b>Explain your method.</b>")).toBeVisible();
    const input = await screen.findByRole("textbox", { name: "Answer text" });
    expect(screen.getByText("Upload comes later")).toBeVisible();
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "My solution" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Draft")).toBeVisible();
    const submit = screen.getByRole("button", { name: "Submit" });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    expect(await screen.findByText("Submitted")).toBeVisible();
    expect(
      mockDb.assignmentSubmissions.filter((s) => s.assignmentId === assignment.id),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("link", { name: "Back to assignments" }));
    expect(await screen.findByRole("link", { name: assignment.title })).toBeVisible();
  });

  it("shows a late warning and records a late HTTPS submission", async () => {
    const { who, assignment } = workForLearner();
    assignment.dueAt = "2021-01-01T00:00:00Z";
    assignment.submissionKinds = ["link"];
    renderApp(route, { as: who, modules: MODULES });
    fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
    const link = await screen.findByLabelText("Answer link (HTTPS)");
    expect(screen.getByText("Late")).toBeVisible();
    expect(screen.queryByLabelText("Answer text")).toBeNull();
    fireEvent.change(link, { target: { value: "http://example.org/work" } });
    const send = screen.getByRole("button", { name: "Submit" });
    expect(send).toBeDisabled();
    fireEvent.change(link, { target: { value: "https://example.org/work" } });
    fireEvent.click(send);
    expect(await screen.findByText("Late", { selector: '[role="status"]' })).toBeVisible();
  });

  it.each(["closed", "cutoff"])(
    "locks a %s assignment and shows the returned status",
    async (reason) => {
      const { who, assignment } = workForLearner();
      assignment.dueAt = "2021-01-01T00:00:00Z";
      if (reason === "closed") assignment.status = "closed";
      else assignment.lateUntil = "2021-01-02T00:00:00Z";
      const personId = mockDb.users.find((u) => u.id === who.userId)!.personId;
      const learner = mockDb.learners.find((l) => l.personId === personId)!;
      const base = mockDb.assignmentSubmissions.find(
        (s) => s.tenantId === tenant && s.status === "returned",
      )!;
      mockDb.assignmentSubmissions.push({
        ...base,
        id: "returned-homework",
        learnerId: learner.id,
        assignmentId: assignment.id,
        groupLearnerIds: [],
      });
      renderApp(route, { as: who, modules: MODULES });
      fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
      expect(await screen.findByText("Submissions are closed.")).toBeVisible();
      expect(screen.getByText("Returned")).toBeVisible();
      expect(screen.getByLabelText("Answer text")).toHaveAttribute("readonly");
      expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    },
  );

  it("shows teachers the attempts and statuses without answer text or submission controls", async () => {
    const teacher = { ...persona(tenant, "teacher"), userId: USER.rvAmira };
    const personId = mockDb.users.find((u) => u.id === teacher.userId)!.personId;
    const staff = mockDb.roleProfiles.find((p) => p.kind === "staff" && p.personId === personId)!;
    const space = mockDb.courseSpaces.find(
      (s) => s.staffProfileIds.includes(staff.id) && s.status === "published",
    )!;
    const seed = mockDb.assignments.find((a) => a.tenantId === tenant)!;
    const assignment = {
      ...seed,
      id: "assignment-staff-list",
      courseSpaceId: space.id,
      status: "published" as const,
    };
    assignment.title = "Teacher tracking example";
    mockDb.assignments.push(assignment);
    const base = mockDb.assignmentSubmissions.find((s) => s.tenantId === tenant)!;
    mockDb.assignmentSubmissions.push({
      ...base,
      id: "sub-staff-list",
      assignmentId: assignment.id,
      text: "Private answer text",
    });
    renderApp(route, { as: teacher, modules: MODULES });
    fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
    expect(await screen.findByRole("heading", { name: "Submissions" })).toBeVisible();
    const list = (await screen.findByText(`Attempt ${base.attempt}`)).closest("li")!;
    expect(
      within(list).getByText(/^(draft|submitted|late|returned|resubmission requested)$/i),
    ).toBeVisible();
    expect(screen.queryByText("Private answer text")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("keeps a queued submission when the learner returns to the assignment list", async () => {
    const { who, assignment } = workForLearner();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: who, modules: MODULES });
      fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
      const input = await screen.findByLabelText("Answer text");
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      fireEvent.change(input, { target: { value: "Saved offline" } });
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      expect(await screen.findByText("Queued — will send when online")).toBeVisible();
      fireEvent.click(screen.getByRole("link", { name: "Back to assignments" }));
      await screen.findByRole("link", { name: assignment.title });
      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() =>
        expect(
          mockDb.assignmentSubmissions.find((s) => s.assignmentId === assignment.id)?.status,
        ).toBe("submitted"),
      );
      fireEvent.click(screen.getByRole("link", { name: assignment.title }));
      expect(await screen.findByText("Submitted")).toBeVisible();
    } finally {
      online.mockRestore();
    }
  });

  it("starts with the own courses of a teacher and opens a linked assignment of another", async () => {
    const teacher = { ...persona(tenant, "teacher"), userId: USER.rvTom };
    const personId = mockDb.users.find((u) => u.id === teacher.userId)!.personId;
    const staff = mockDb.roleProfiles.find((p) => p.kind === "staff" && p.personId === personId)!;
    const north = new Set(
      mockDb.classGroups.filter((g) => g.campusId === CAMPUS.riversideNorth).map((g) => g.id),
    );
    const here = mockDb.courseSpaces.filter(
      (s) => s.tenantId === tenant && s.classGroupIds.some((id) => north.has(id)),
    );
    const [own, other] = here as [(typeof here)[0], (typeof here)[0]];
    for (const space of here) space.staffProfileIds = ["rp-someone-else"];
    own.staffProfileIds = [staff.id];
    const seed = mockDb.assignments.find((a) => a.tenantId === tenant)!;
    const add = (id: string, courseSpaceId: string) =>
      mockDb.assignments.push({ ...seed, id, title: `Work ${id}`, courseSpaceId });
    add("own-work", own.id);
    add("other-work", other.id);

    renderApp(route, { as: teacher, modules: MODULES });
    expect(await screen.findByRole("link", { name: "Work own-work" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Work other-work" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Course"), { target: { value: "" } });
    fireEvent.click(await screen.findByRole("link", { name: "Work other-work" }));
    expect(await screen.findByRole("heading", { name: "Work other-work" })).toBeVisible();
  });

  it("hides the route from guardians", async () => {
    renderApp(route, { as: persona(tenant, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Assignments" })).toBeNull();
  });

  it("opens a detail view in the RTL pseudo-locale", async () => {
    const { who, assignment } = workForLearner();
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ [tenant]: "ar-XB" }));
    renderApp(route, { as: who, modules: MODULES });
    fireEvent.click(await screen.findByRole("link", { name: assignment.title }));
    expect(await screen.findByRole("heading", { name: assignment.title })).toBeVisible();
    expect((await screen.findAllByRole("textbox"))[0]).toBeVisible();
  });
});
