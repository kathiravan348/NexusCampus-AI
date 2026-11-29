import { mockDb, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LiveSessionView } from "./LiveSessionView";

function setup(asStaff: boolean) {
  const tenant = TENANT.riverside;
  const ended = mockDb.liveSessions.find(
    (s) =>
      s.tenantId === tenant &&
      s.status === "ended" &&
      mockDb.liveJoins.some((j) => j.sessionId === s.id) &&
      mockDb.liveRecordings.some((r) => r.sessionId === s.id),
  )!;
  const space = mockDb.courseSpaces.find((s) => s.id === ended.courseSpaceId)!;
  const personId = mockDb.users.find((u) => u.id === USER.rvAmira)!.personId;
  const staff = mockDb.roleProfiles.find((p) => p.personId === personId && p.kind === "staff")!;
  if (!space.staffProfileIds.includes(staff.id)) space.staffProfileIds.push(staff.id);
  const join = mockDb.liveJoins.find((j) => j.sessionId === ended.id)!;
  // Repeat one participant and include a second person so row count differs from headcount.
  const other = mockDb.roleProfiles.find((p) => p.tenantId === tenant && p.id !== join.profileId)!;
  const sample = { ...join, durationSeconds: 120, leftAt: null };
  mockDb.liveJoins = [
    sample,
    { ...sample, id: "rejoined", durationSeconds: 60 },
    { ...sample, id: "other-join", profileId: other.id, durationSeconds: 300 },
  ];
  const rec = mockDb.liveRecordings.find((r) => r.sessionId === ended.id)!;
  mockDb.liveRecordings = [
    { ...rec, status: "ready", visibleToLearners: true, sizeBytes: 1234, durationSeconds: 120 },
    { ...rec, id: "private-recording", status: "ready", visibleToLearners: false, sizeBytes: 9876 },
    { ...rec, id: "processing-recording", status: "processing", visibleToLearners: true },
  ];
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LiveSessionView
        sessionId={ended.id}
        spaces={[space]}
        staffIds={asStaff ? [staff.id] : []}
        activeStaffIds={asStaff ? [staff.id] : []}
        ownIds={[join.profileId]}
        admin={false}
        host={asStaff}
      />
    </AppProviders>,
  );
  return { ended, join, other };
}

it("aggregates distinct people and all join minutes without rendering profile identifiers", async () => {
  const { ended, join, other } = setup(true);
  expect(await screen.findByRole("heading", { name: ended.title })).toBeInTheDocument();
  expect(await screen.findByText("People: 2 · Total minutes: 8")).toBeInTheDocument();
  expect(await screen.findByText("Processing")).toBeInTheDocument();
  expect(screen.queryByText(/^You joined at/)).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(join.profileId);
  expect(document.body).not.toHaveTextContent(other.id);
});

it("renders only own joins and ready, shared recording metadata for the learner view", async () => {
  setup(false);
  expect(await screen.findByText(/^You joined at .*Minutes: 2$/)).toBeInTheDocument();
  expect(screen.getAllByText(/^You joined at /)).toHaveLength(2);
  expect(await screen.findByText("Ready")).toBeInTheDocument();
  expect(screen.getByText("Size in bytes: 1,234")).toBeInTheDocument();
  expect(screen.getByText("Duration in seconds: 120")).toBeInTheDocument();
  expect(screen.getByText(/^Deleted on /)).toBeInTheDocument();
  expect(screen.getByText("Participants were told this session was recorded.")).toBeInTheDocument();
  expect(screen.queryByText("Processing")).not.toBeInTheDocument();
  expect(screen.queryByText("Size in bytes: 9,876")).not.toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
