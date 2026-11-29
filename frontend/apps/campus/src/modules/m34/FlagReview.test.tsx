import { ONLINE_TEST, TENANT, USER, mockDb, roleId } from "@nexus/mocks";
import { createNexusQueryClient, useTestAttempts } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp, signInAs } from "../../test/renderApp";

function Score({ testId, attemptId }: { testId: string; attemptId: string }) {
  const attempts = useTestAttempts(testId);
  const row = attempts.data?.items.find((attempt) => attempt.id === attemptId);
  return row ? <output aria-label="Attempt score">{JSON.stringify(row.scorePoints)}</output> : null;
}

function riversideSession() {
  const tenantId = TENANT.riverside;
  const testId = ONLINE_TEST.rvFracQuiz;
  const attempt = mockDb.testAttempts.find((row) => row.testId === testId)!;
  attempt.status = "marked";
  attempt.submittedAt ??= attempt.startedAt;
  attempt.scorePoints = 3;
  const entitlement = mockDb.entitlements.find(
    (row) => row.moduleId === "M34" && row.tenantId === TENANT.northbridge,
  )!;
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => row.tenantId !== tenantId || row.moduleId !== "M34",
  );
  mockDb.entitlements.push({ ...entitlement, tenantId });
  const role = mockDb.roles.find((row) => row.id === roleId(tenantId, "teacher"))!;
  role.permissions = role.permissions.filter(
    (permission) => permission !== "m34.proctoring.manage",
  );
  if (!role.permissions.includes("m34.flag.review")) role.permissions.push("m34.flag.review");
  const base = mockDb.proctoringSessions.find((row) => row.tenantId === TENANT.northbridge)!;
  const session = {
    ...base,
    tenantId,
    testId,
    id: "session-rv-review",
    learnerId: attempt.learnerId,
    attemptId: attempt.id,
    identityResult: "pending" as const,
    identityCheckedAt: null,
    identityCheckedByStaffProfileId: null,
  };
  mockDb.proctoringSessions.push(session);
  const flag = mockDb.proctoringFlags.find((row) => row.review === "pending")!;
  for (const id of ["first", "second"]) {
    mockDb.proctoringFlags.push({
      ...flag,
      id: "flag-rv-" + id,
      tenantId,
      sessionId: session.id,
      reason: id,
      occurredAt: "2025-01-01T00:00:00Z",
      source: "ai",
      aiGenerated: true,
      confidenceBps: 8250,
      offsetSeconds: 65,
    });
  }
  return session;
}

describe("FlagReview", () => {
  it("lets a Riverside reviewer dismiss and uphold, and reads the same attempt score after review", async () => {
    const session = riversideSession();
    const who = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
    signInAs(who);
    function readScore() {
      return render(
        <AppProviders
          db={freshDb()}
          createClient={() =>
            createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <Score testId={session.testId} attemptId={session.attemptId} />
        </AppProviders>,
      );
    }
    const initial = readScore();
    const before = (await screen.findByLabelText("Attempt score")).textContent;
    expect(before).toBe("3");
    initial.unmount();
    const view = renderApp("/teaching/proctoring", { as: who, modules: MODULES });
    const listRow = (await screen.findByText("2 pending flags")).closest("li")!;
    fireEvent.click(within(listRow).getByRole("link"));
    expect(await screen.findByRole("heading", { name: "Identity check" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Verified" })).toBeNull();
    const first = within((await screen.findByText("first")).closest("li")!);
    expect(first.getByText("AI suggestion")).toBeVisible();
    expect(first.getByText("Confidence: 82.5%")).toBeVisible();
    expect(first.getByText("Offset 01:05")).toBeVisible();
    fireEvent.click(first.getByRole("button", { name: "Dismiss" }));
    expect(await first.findByText("Dismissed")).toBeVisible();
    expect(first.getByText("No note recorded.")).toBeVisible();

    const second = within(screen.getByText("second").closest("li")!);
    fireEvent.click(second.getByRole("button", { name: "Uphold" }));
    expect(await second.findByText("Enter a note to uphold this flag.")).toBeVisible();
    const note = second.getByRole("textbox", { name: "Review note" });
    fireEvent.change(note, { target: { value: "x".repeat(1001) } });
    fireEvent.click(second.getByRole("button", { name: "Uphold" }));
    expect(await second.findByText("Keep the note at 1,000 characters or fewer.")).toBeVisible();
    fireEvent.change(note, { target: { value: "  Confirmed with staff  " } });
    fireEvent.click(second.getByRole("button", { name: "Uphold" }));
    expect(await second.findByText("Upheld")).toBeVisible();
    expect(second.getByText("Confirmed with staff")).toBeVisible();
    expect(second.getByText(/^Reviewed by /)).toBeVisible();
    expect(second.queryByRole("textbox")).toBeNull();
    view.unmount();
    readScore();
    expect((await screen.findByLabelText("Attempt score")).textContent).toBe(before);
  });
});
