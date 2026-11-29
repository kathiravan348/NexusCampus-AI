import { mockDb, roleId, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LiveSummaryPanel } from "./LiveSummaryPanel";

function openDraft(aiEnabled: boolean) {
  const tenant = TENANT.riverside;
  const summary = mockDb.liveSummaries.find((s) => s.tenantId === tenant)!;
  summary.status = "draft";
  summary.publishedAt = null;
  summary.publishedByStaffProfileId = null;
  summary.chapters = [{ title: "Review exercise", startSeconds: 65 }];
  const session = mockDb.liveSessions.find((s) => s.id === summary.sessionId)!;
  const person = mockDb.users.find((u) => u.id === USER.rvAmira)!.personId;
  const staff = mockDb.roleProfiles.find((p) => p.personId === person && p.kind === "staff")!;
  const space = mockDb.courseSpaces.find((s) => s.id === session.courseSpaceId)!;
  if (!space.staffProfileIds.includes(staff.id)) space.staffProfileIds.push(staff.id);
  mockDb.roles
    .find((r) => r.id === roleId(tenant, "teacher"))!
    .permissions.push("m36.live.host", "m36.live.read");
  const settings = mockDb.aiSettings.find((s) => s.tenantId === tenant)!;
  settings.enabled = aiEnabled;
  settings.modules["M36"] = true;
  settings.blockedModules = settings.blockedModules.filter((id) => id !== "M36");
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LiveSummaryPanel sessionId={session.id} staff canPublish />
    </AppProviders>,
  );
  return { summary, staff };
}

it("explains offline publishing and the institution's AI switch, preserving the draft", async () => {
  const { summary } = openDraft(false);
  const publish = await screen.findByRole("button", { name: "Publish" });
  expect(screen.getByText("AI generated")).toBeInTheDocument();
  expect(screen.getByText("01:05")).toBeInTheDocument();
  expect(screen.getByText("Review exercise")).toBeInTheDocument();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(publish).toBeDisabled();
    expect(screen.getByText("Publishing needs a connection")).toBeInTheDocument();
  } finally {
    online.mockRestore();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  }
  fireEvent.click(publish);
  expect(
    await screen.findByText("AI summaries are switched off for your institution"),
  ).toBeInTheDocument();
  expect(mockDb.liveSummaries.find((s) => s.id === summary.id)?.status).toBe("draft");
  expect(screen.getByText("Draft")).toBeInTheDocument();
});

it("recognizes a summary published by another host while the draft was open", async () => {
  const { summary, staff } = openDraft(true);
  const publish = await screen.findByRole("button", { name: "Publish" });
  summary.status = "published";
  summary.publishedByStaffProfileId = staff.id;
  summary.publishedAt = new Date(Math.max(Date.now(), Date.parse(summary.createdAt))).toISOString();
  fireEvent.click(publish);
  expect(await screen.findByText("Already published")).toBeInTheDocument();
  expect(screen.getByText("Published")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
});
