import { TENANT, mockDb, roleId } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

describe("SessionList", () => {
  it("groups sessions by test, counts pending flags, and opens the selected learner's review", async () => {
    const tenant = TENANT.northbridge;
    const role = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
    if (!role.permissions.includes("m34.flag.review")) role.permissions.push("m34.flag.review");
    const flag = mockDb.proctoringFlags.find(
      (row) => row.tenantId === tenant && row.review === "pending",
    )!;
    const session = mockDb.proctoringSessions.find((row) => row.id === flag.sessionId)!;
    const test = mockDb.onlineTests.find((row) => row.id === session.testId)!;
    const learner = mockDb.learners.find((row) => row.id === session.learnerId)!;
    const name = mockDb.people.find((row) => row.id === learner.personId)!.legalName;
    const pending = mockDb.proctoringFlags.filter(
      (row) => row.sessionId === session.id && row.review === "pending",
    ).length;
    renderApp("/teaching/proctoring", { as: persona(tenant, "teacher"), modules: MODULES });
    const group = (await screen.findByRole("heading", { level: 2, name: test.title })).closest(
      "section",
    )!;
    const link = await within(group).findByRole("link", { name });
    const row = within(link.closest("li")!);
    expect(
      await row.findByText(pending === 1 ? "1 pending flag" : pending + " pending flags"),
    ).toBeVisible();
    expect(row.getByText(/^Identity: /)).toBeVisible();
    expect(row.getByText(session.startedAt ? /^Started / : "Not started yet")).toBeVisible();
    expect(row.getByText(session.endedAt ? /^Ended / : "Not ended yet")).toBeVisible();
    fireEvent.click(link);
    expect(
      await screen.findByRole("heading", { level: 2, name: name + " — " + test.title }),
    ).toBeVisible();
    expect(await screen.findByText(flag.reason)).toBeVisible();
    expect(screen.queryByRole("link", { name: /recording/i })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Back to proctoring review" }));
    expect(await screen.findByRole("link", { name })).toBeVisible();
  });
});
