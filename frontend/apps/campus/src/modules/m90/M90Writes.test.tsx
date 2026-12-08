import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/governance";
const T = { timeout: 5000 } as const;

function observePosts() {
  const fetch = vi.spyOn(globalThis, "fetch");
  return {
    restore: () => fetch.mockRestore(),
    calls: () =>
      fetch.mock.calls.filter(([request, init]) => {
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        const url = request instanceof Request ? request.url : String(request);
        return method === "POST" && /\/(governance-|policy-)/.test(url);
      }),
  };
}

function setup(who: "admin" | "learner") {
  const as = persona(tenant, who);
  const viewer = mockDb.users.find((row) => row.id === as.userId)!;
  const kind = who === "admin" ? "staff" : "learner";
  const profile = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.personId === viewer.personId && row.kind === kind,
  )!;
  Object.assign(profile, { effectiveFrom: "2020-01-01", effectiveTo: null, status: "active" });
  return as;
}

function policyFixture() {
  const version = mockDb.policyVersions.find(
    (row) =>
      row.tenantId === tenant &&
      row.status === "approved" &&
      mockDb.policies.some((policy) => policy.id === row.policyId && policy.active),
  )!;
  const policy = mockDb.policies.find((row) => row.id === version.policyId)!;
  return { policy, version };
}

function seedScheduledMeeting() {
  const template = mockDb.governanceMeetings.find((row) => row.tenantId === tenant)!;
  const meeting = {
    ...template,
    id: "test-m90-scheduled",
    title: "Scheduled governance test meeting",
    startsAt: "2024-01-01T08:00:00Z",
    endsAt: "2024-01-01T09:00:00Z",
    status: "scheduled",
    cancelReason: null,
  } as const;
  mockDb.governanceMeetings.push(meeting);
  return meeting;
}

function setOnline(spy: { mockReturnValue: (value: boolean) => unknown }, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

async function detail(title: string) {
  const heading = await screen.findByRole("heading", { name: title }, T);
  const row = within(heading.closest("li")!);
  fireEvent.click(row.getByRole("button", { name: "View details" }));
  return row;
}

async function dialogFor(trigger: string, title = trigger) {
  fireEvent.click(await screen.findByRole("button", { name: trigger }, T));
  return within(await screen.findByRole("dialog", { name: title }, T));
}

async function fill(scope: ReturnType<typeof within>, label: string | RegExp, value: string) {
  fireEvent.change(await scope.findByLabelText(label, {}, T), { target: { value } });
}

async function submit(scope: ReturnType<typeof within>, name = "Save") {
  fireEvent.click(await scope.findByRole("button", { name }, T));
}

async function openMeetings() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Meetings" }, T));
}

function statusText() {
  return screen
    .getAllByRole("status")
    .map((item) => item.textContent)
    .join(" ");
}

describe("M90 writes", () => {
  it("schedules and holds a meeting, records a resolution, and maps a duplicate conflict", async () => {
    renderApp(route, { as: setup("admin"), modules: MODULES });
    await openMeetings();
    const schedule = await dialogFor("Schedule meeting");
    await fill(schedule, /^Meeting title/, "M90 test meeting");
    await fill(schedule, /^Start/, "2024-02-01T10:00");
    await fill(schedule, /^End/, "2024-02-01T11:00");
    await fill(schedule, /^Agenda items/, "Budget update\nReview submissions");
    await submit(schedule);
    const row = await detail("M90 test meeting");
    expect(await row.findByRole("list", { name: "Agenda" }, T)).toHaveTextContent(
      /Budget update.*Review submissions/,
    );
    fireEvent.click(await row.findByRole("button", { name: "Mark held" }, T));
    expect(await row.findByText("Held", { exact: true }, T)).toBeVisible();
    for (let attempt = 0; attempt < 2; attempt++) {
      const resolution = await dialogFor("Record resolution");
      await fill(resolution, /^Resolution number/, "M90-TEST");
      await fill(resolution, /^Resolution text/, "Private resolution wording");
      await fill(resolution, /^Votes for/, "3");
      await submit(resolution);
      if (attempt === 0) {
        expect(await row.findByText("M90-TEST", {}, T)).toBeVisible();
        expect(await row.findByText("Resolution recorded.", {}, T)).toBeVisible();
      }
    }
    expect(await screen.findByRole("alert", {}, T)).toHaveTextContent(
      "conflicts with an existing record",
    );
    expect(statusText()).not.toContain("Private resolution wording");
  });

  it("confirms cancellation without including the reason in the success announcement", async () => {
    const meeting = seedScheduledMeeting();
    renderApp(route, { as: setup("admin"), modules: MODULES });
    await openMeetings();
    const row = await detail(meeting.title);
    const trigger = await row.findByRole("button", { name: "Cancel" }, T);
    fireEvent.click(trigger);
    const first = within(await screen.findByRole("dialog", { name: "Cancel meeting" }, T));
    await submit(first, "Go back");
    await waitFor(() => expect(trigger).toHaveFocus(), T);
    const dialog = await dialogFor("Cancel", "Cancel meeting");
    await fill(dialog, /^Cancellation reason/, "Private reason");
    await submit(dialog, "Confirm");
    expect(await row.findByText("Meeting cancelled.", {}, T)).toBeVisible();
    expect(statusText()).not.toContain("Private reason");
  });

  it("confirms draft minutes and requires text when editing an AI summary", async () => {
    const approved = mockDb.governanceMinutes.find(
      (row) => row.tenantId === tenant && row.status === "approved",
    )!;
    const draft = {
      ...approved,
      id: "test-m90-draft-minutes",
      version: approved.version + 20,
      status: "draft",
      approvedAt: null,
      approvedByStaffProfileId: null,
    } as const;
    mockDb.governanceMinutes.push(draft);
    const meeting = mockDb.governanceMeetings.find((row) => row.id === draft.meetingId)!;
    mockDb.governanceMinutesAiSummaries.push({
      id: "test-m90-ai-summary",
      tenantId: tenant,
      minutesId: draft.id,
      aiGenerated: true,
      summary: "Private summary wording",
      actionItems: [],
      createdAt: draft.createdAt,
      decision: "pending",
      decidedAt: null,
      decidedByStaffProfileId: null,
    });
    const posts = observePosts();
    try {
      renderApp(route, { as: setup("admin"), modules: MODULES });
      await openMeetings();
      const row = await detail(meeting.title);
      const list = await row.findByRole("list", { name: "Minutes" }, T);
      const minutes = within((await within(list).findByText("Draft", {}, T)).closest("li")!);
      const approve = await dialogFor("Approve minutes");
      expect(posts.calls()).toHaveLength(0);
      await submit(approve, "Confirm");
      expect(await minutes.findByText("Minutes approved.", {}, T)).toBeVisible();
      expect(minutes.queryByRole("button", { name: "Approve minutes" })).not.toBeInTheDocument();
      const text = await minutes.findByText("Private summary wording", {}, T);
      const summary = within(text.parentElement!);
      expect(summary.getByText("AI suggestion — a person decides")).toBeVisible();
      fireEvent.click(summary.getByRole("button", { name: "Edit" }));
      const edit = within(await screen.findByRole("dialog", { name: "Edit AI summary" }, T));
      await submit(edit);
      expect(
        await edit.findByText("Enter a summary of 1 to 2,000 characters.", {}, T),
      ).toBeVisible();
      expect(posts.calls()).toHaveLength(1);
      await submit(edit, "Cancel");
      fireEvent.click(summary.getByRole("button", { name: "Accept" }));
      expect(await summary.findByText("Accepted", {}, T)).toBeVisible();
      expect(posts.calls()).toHaveLength(2);
      expect(statusText()).not.toContain("Private summary wording");
    } finally {
      posts.restore();
    }
  });

  it.each([true, false])(
    "lets a learner acknowledge a policy when online is %s",
    async (connected) => {
      const { policy, version } = policyFixture();
      Object.assign(version, {
        acknowledgementRequired: true,
        audiences: ["learners"],
        acknowledgeWithinDays: 30,
      });
      mockDb.policyAcknowledgements.splice(0);
      const as = setup("learner");
      const db = freshDb();
      const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
      const posts = observePosts();
      try {
        const { router } = renderApp(route, { as, modules: MODULES, db });
        const heading = await screen.findByRole("heading", { name: policy.title }, T);
        let row = within(heading.closest("li")!);
        const acknowledge = await row.findByRole("button", { name: "Acknowledge" }, T);
        if (!connected) setOnline(online, false);
        fireEvent.click(acknowledge);
        fireEvent.click(acknowledge);
        if (!connected) {
          expect(await row.findByText("Waiting to send", {}, T)).toBeVisible();
          const entries = await listOutbox(db, { tenantId: tenant, userId: as.userId });
          expect(entries.filter((entry) => entry.operation === "policy.acknowledge")).toHaveLength(
            1,
          );
          expect(posts.calls()).toHaveLength(0);
          await act(() => router.navigate("/"));
          await act(() => router.navigate(route));
          row = within(
            (await screen.findByRole("heading", { name: policy.title }, T)).closest("li")!,
          );
          expect(await row.findByText("Waiting to send", {}, T)).toBeVisible();
          expect(row.queryByRole("button", { name: "Acknowledge" })).not.toBeInTheDocument();
          setOnline(online, true);
        }
        expect(await row.findByText("Acknowledged", {}, T)).toBeVisible();
        expect(posts.calls()).toHaveLength(1);
      } finally {
        posts.restore();
        setOnline(online, true);
        online.mockRestore();
      }
    },
  );

  it("approves a draft policy and supersedes its current version", async () => {
    const { policy, version } = policyFixture();
    mockDb.policyVersions.push({
      ...version,
      id: "test-m90-policy-draft",
      version: version.version + 20,
      status: "draft",
      approvingBodyId: null,
      approvedAt: null,
      approvedByStaffProfileId: null,
      effectiveFrom: null,
      nextReviewOn: null,
    });
    renderApp(route, { as: setup("admin"), modules: MODULES });
    const heading = await screen.findByRole("heading", { name: policy.title }, T);
    const row = within(heading.closest("li")!);
    const versionLabel = await row.findByText(`Version ${version.version + 20}`, {}, T);
    const draft = within(versionLabel.closest("li")!);
    fireEvent.click(await draft.findByRole("button", { name: "Approve version" }, T));
    const dialog = within(await screen.findByRole("dialog", { name: "Approve version" }, T));
    expect(dialog.getByText(/supersedes the current approved version/)).toBeVisible();
    await fill(dialog, /^Effective from/, "2025-05-01");
    await submit(dialog, "Confirm");
    expect(await row.findByText("Superseded", {}, T)).toBeVisible();
    expect(await row.findByText("Policy version approved.", {}, T)).toBeVisible();
  });

  it("disables online-only writes when disconnected", async () => {
    const meeting = seedScheduledMeeting();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const posts = observePosts();
    try {
      renderApp(route, { as: setup("admin"), modules: MODULES });
      await openMeetings();
      const row = await detail(meeting.title);
      const buttons = await Promise.all([
        screen.findByRole("button", { name: "Schedule meeting" }, T),
        row.findByRole("button", { name: "Mark held" }, T),
        row.findByRole("button", { name: "Cancel" }, T),
      ]);
      setOnline(online, false);
      expect(await screen.findByText("Connect to save", {}, T)).toBeVisible();
      for (const button of buttons) {
        expect(button).toBeDisabled();
        fireEvent.click(button);
      }
      expect(posts.calls()).toHaveLength(0);
    } finally {
      posts.restore();
      setOnline(online, true);
      online.mockRestore();
    }
  });
});
