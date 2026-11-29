import { mockDb, roleId, TENANT, USER } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/teaching/learning";

describe("LearningPage", () => {
  it("shows a teacher their course, learner picker and granted sessions tab", async () => {
    const teacher = { ...persona(tenant, "teacher"), userId: USER.rvAmira };
    mockDb.roles
      .find((r) => r.id === roleId(tenant, "teacher"))!
      .permissions.push("m35.transcript.read");
    renderApp(route, { as: teacher, modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "AI tutor and learning paths" }),
    ).toBeInTheDocument();
    const space = await screen.findByLabelText("Course space");
    const path = mockDb.learningPaths.find((p) => p.tenantId === tenant)!;
    fireEvent.change(space, { target: { value: path.courseSpaceId } });
    expect(await screen.findByRole("option", { name: "Mia Bennett" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Tutor sessions" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Tutor settings" })).not.toBeInTheDocument();
    expect(await screen.findByTestId("last-synced")).toBeInTheDocument();
    const tab = screen.getByRole("tab", { name: "Mastery" });
    fireEvent.keyDown(tab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Learning paths" })).toHaveFocus();
    expect(await screen.findByText(path.steps[0]!.reason)).toBeInTheDocument();
  });

  it("shows only the granted learner's own mastery and path", async () => {
    const who = persona(tenant, "learner");
    const user = mockDb.users.find((u) => u.id === who.userId)!;
    const path = mockDb.learningPaths.find((p) => p.tenantId === tenant)!;
    const learner = mockDb.learners.find((l) => l.personId === user.personId)!;
    const space = mockDb.courseSpaces.find((s) => s.id === path.courseSpaceId)!;
    const enrolment = mockDb.enrolments.find(
      (e) =>
        e.learnerId === path.learnerId &&
        e.classGroupId &&
        space.classGroupIds.includes(e.classGroupId),
    )!;
    if (path.learnerId !== learner.id) {
      mockDb.enrolments.push({ ...enrolment, id: "enr-m35-self", learnerId: learner.id });
      const mastery = mockDb.masteryRecords.find((row) => row.learnerId === path.learnerId)!;
      mockDb.masteryRecords.push({ ...mastery, learnerId: learner.id });
      mockDb.learningPaths.push({
        ...path,
        id: "lpa-m35-self",
        learnerId: learner.id,
        steps: path.steps.map((s) => ({ ...s, reason: "My next step" })),
      });
    }
    mockDb.roles
      .find((r) => r.id === roleId(tenant, "learner"))!
      .permissions.push("m35.mastery.read");
    renderApp(route, { as: who, modules: MODULES });
    fireEvent.change(await screen.findByLabelText("Course space"), { target: { value: space.id } });
    expect(await screen.findByText(/^Evidence count /)).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Tutor settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Tutor sessions" })).not.toBeInTheDocument();
    const mastery = screen.getByRole("tabpanel", { name: "Mastery" });
    expect(within(mastery).queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Learning paths" }));
    const own = mockDb.learningPaths.find((p) => p.learnerId === learner.id)!;
    expect((await screen.findAllByText(own.steps[0]!.reason)).length).toBeGreaterThan(0);
    if (path.learnerId !== learner.id)
      expect(screen.queryByText(path.steps[0]!.reason)).not.toBeInTheDocument();
  });

  it("restores cached mastery for the same viewer offline", async () => {
    const who = { ...persona(tenant, "teacher"), userId: USER.rvAmira };
    const db = freshDb();
    const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
    const original = renderApp(route, { as: who, modules: MODULES, db });
    fireEvent.change(await screen.findByLabelText("Course space"), {
      target: { value: path.courseSpaceId },
    });
    const score = (await screen.findByText(/^Score /)).textContent!;
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        // Wait until the selected learner's query has reached persistent storage.
        expect(
          cached?.data.clientState.queries.some(
            (q) =>
              JSON.stringify(q.queryKey).includes(path.learnerId) &&
              JSON.stringify(q.queryKey).includes(path.courseSpaceId),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    original.unmount();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      fireEvent.change(await screen.findByLabelText("Course space"), {
        target: { value: path.courseSpaceId },
      });
      expect(await screen.findByText(score)).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it.each(["guardian", "learner"] as const)("hides navigation for a default %s", async (role) => {
    renderApp(route, { as: persona(tenant, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "AI tutor and learning paths" }),
    ).not.toBeInTheDocument();
  });
});
