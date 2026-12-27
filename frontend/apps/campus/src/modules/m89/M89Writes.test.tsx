import type { PracticalLogEntry } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/labs";
const T = { timeout: 5000 } as const;
const queuedText = "Queued — sends when you are back online";

function setup() {
  const as = persona(tenant, "teacher");
  const viewer = mockDb.users.find((row) => row.id === as.userId)!;
  const staff = mockDb.roleProfiles.find(
    (row) => row.personId === viewer.personId && row.tenantId === tenant && row.kind === "staff",
  )!;
  const competency = mockDb.practicalCompetencies.find(
    (row) => row.tenantId === tenant && row.active,
  )!;
  const learner = mockDb.learners.find((row) => row.tenantId === tenant)!;
  const person = mockDb.people.find((row) => row.id === learner.personId)!;
  // Give these tests a learner with no existing practical entries or progress.
  for (const rows of [mockDb.practicalLogEntries, mockDb.practicalProgress]) {
    for (let index = rows.length - 1; index >= 0; index--) {
      if (rows[index]?.learnerId === learner.id) rows.splice(index, 1);
    }
  }
  return { as, staff, competency, learner, name: person.preferredName || person.legalName };
}

function seedEntry(fixture: ReturnType<typeof setup>, id: string, supervisor = fixture.staff.id) {
  const entry: PracticalLogEntry = {
    id,
    clientId: crypto.randomUUID(),
    tenantId: tenant,
    learnerId: fixture.learner.id,
    competencyId: fixture.competency.id,
    supervisorStaffProfileId: supervisor,
    startedAt: "2025-02-03T03:30:00Z",
    endedAt: "2025-02-03T04:30:00Z",
    createdAt: "2025-02-03T04:30:00Z",
    updatedAt: "2025-02-03T04:30:00Z",
    assetId: null,
    note: null,
    evidenceFileIds: [],
    status: "submitted",
    decidedAt: null,
    rejectionNote: null,
  };
  mockDb.practicalLogEntries.push(entry);
  return entry;
}

async function pickLearner(fixture: ReturnType<typeof setup>) {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Practical sign-off" }));
  const picker = await screen.findByRole("combobox", { name: "Learner" });
  expect(await within(picker).findByRole("option", { name: fixture.name })).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: fixture.learner.id } });
}

async function fillRecord(fixture: ReturnType<typeof setup>) {
  const trigger = await screen.findByRole("button", { name: "Record entry" });
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog", { name: "Record entry" });
  fireEvent.change(within(dialog).getByLabelText("Competency"), {
    target: { value: fixture.competency.id },
  });
  fireEvent.change(within(dialog).getByLabelText("Start"), {
    target: { value: "2025-02-07T09:00" },
  });
  fireEvent.change(within(dialog).getByLabelText("End"), {
    target: { value: "2025-02-07T10:00" },
  });
  fireEvent.change(within(dialog).getByLabelText("Note (optional)"), {
    target: { value: "Bench test complete" },
  });
  return { trigger, save: within(dialog).getByRole("button", { name: "Save" }) };
}

function observePosts() {
  const fetch = vi.spyOn(globalThis, "fetch");
  return {
    restore: () => fetch.mockRestore(),
    calls: (path: string) =>
      fetch.mock.calls.filter(([request, init]) => {
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        const url = request instanceof Request ? request.url : String(request);
        return method === "POST" && new URL(url, "http://localhost").pathname.endsWith(path);
      }),
  };
}

describe("M89 practical writes", () => {
  it("records an entry, signs it off and refreshes the learner's progress", async () => {
    const fixture = setup();
    const { router } = renderApp(route, { as: fixture.as, modules: MODULES });
    await pickLearner(fixture);
    const count = fixture.competency.requiredSignoffs;
    const progress = await screen.findByRole("list", { name: "Competencies" });
    expect(within(progress).getAllByText(`0 of ${count} signed off`).length).toBeGreaterThan(0);
    const { trigger, save } = await fillRecord(fixture);
    fireEvent.click(save);
    expect(await screen.findByText("Entry recorded.")).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus(), T);

    const entry = mockDb.practicalLogEntries.find((row) => row.learnerId === fixture.learner.id);
    expect(entry).toMatchObject({ status: "submitted", note: "Bench test complete" });
    const signOff = await screen.findByRole("button", { name: "Sign off" });
    await waitFor(() => expect(signOff).toBeEnabled(), T);
    fireEvent.click(signOff);
    expect(await screen.findByText("Entry signed off.")).toBeInTheDocument();
    expect(await within(progress).findByText(`1 of ${count} signed off`)).toBeInTheDocument();
    for (const status of screen.getAllByRole("status")) {
      expect(status).not.toHaveTextContent(fixture.name);
      expect(status).not.toHaveTextContent("Bench test complete");
    }
    expect(document.title).not.toContain(fixture.name);
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
  });

  it("requires a rejection note and returns focus to the entry after saving", async () => {
    const fixture = setup();
    const entry = seedEntry(fixture, "practical-rejection");
    const posts = observePosts();
    try {
      renderApp(route, { as: fixture.as, modules: MODULES });
      await pickLearner(fixture);
      const reject = await screen.findByRole("button", { name: "Reject" });
      await waitFor(() => expect(reject).toBeEnabled(), T);
      fireEvent.click(reject);
      const dialog = await screen.findByRole("dialog", { name: "Reject" });
      const confirm = within(dialog).getByRole("button", { name: "Confirm rejection" });
      fireEvent.click(confirm);
      expect(await within(dialog).findByText("This field is required")).toBeInTheDocument();
      expect(posts.calls(`/${entry.id}/reject`)).toHaveLength(0);
      fireEvent.change(within(dialog).getByRole("textbox", { name: "Rejection note" }), {
        target: { value: "Repeat the setup check" },
      });
      fireEvent.click(confirm);
      expect(await screen.findByText("Rejection note: Repeat the setup check")).toBeInTheDocument();
      expect(await screen.findByText("Entry rejected.")).toBeInTheDocument();
      const entries = await screen.findByRole("list", { name: "Practical log entries" });
      await waitFor(() => expect(within(entries).getByRole("heading")).toHaveFocus(), T);
    } finally {
      posts.restore();
    }
  });

  it("shows a localized conflict when another supervisor rejects the entry first", async () => {
    const fixture = setup();
    const entry = seedEntry(fixture, "practical-conflict");
    renderApp(route, { as: fixture.as, modules: MODULES });
    await pickLearner(fixture);
    const signOff = await screen.findByRole("button", { name: "Sign off" });
    await waitFor(() => expect(signOff).toBeEnabled(), T);
    const now = new Date().toISOString();
    mockDb.practicalLogEntries[mockDb.practicalLogEntries.indexOf(entry)] = {
      ...entry,
      status: "rejected",
      rejectionNote: "Already decided",
      decidedAt: now,
      updatedAt: now,
    };
    fireEvent.click(signOff);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This practical entry has changed. Refresh and try again.",
    );
  });

  it("offers decisions only on the teacher's own submitted entries", async () => {
    const fixture = setup();
    const other = mockDb.roleProfiles.find(
      (row) => row.tenantId === tenant && row.kind === "staff" && row.id !== fixture.staff.id,
    )!;
    seedEntry(fixture, "practical-other", other.id);
    renderApp(route, { as: fixture.as, modules: MODULES });
    await pickLearner(fixture);
    const entries = await screen.findByRole("list", { name: "Practical log entries" });
    expect(within(entries).getByText("Submitted")).toBeInTheDocument();
    expect(within(entries).queryByRole("button", { name: "Sign off" })).not.toBeInTheDocument();
    expect(within(entries).queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("queues a record once and sends it when the device reconnects", async () => {
    const fixture = setup();
    const db = freshDb();
    const scope = { tenantId: tenant, userId: fixture.as.userId };
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const posts = observePosts();
    try {
      renderApp(route, { as: fixture.as, modules: MODULES, db });
      await pickLearner(fixture);
      expect(
        await screen.findByText("No practical log entries for this learner."),
      ).toBeInTheDocument();
      online.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));

      const { save } = await fillRecord(fixture);
      fireEvent.click(save);
      fireEvent.click(save);
      expect(await screen.findByText(queuedText)).toBeInTheDocument();
      expect(posts.calls("/practical-log-entries")).toHaveLength(0);
      const writes = await listOutbox(db, scope);
      expect(writes.filter((row) => row.operation === "practical.record")).toHaveLength(1);

      online.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      expect(await screen.findByText("Submitted", {}, T)).toBeInTheDocument();
      expect(posts.calls("/practical-log-entries")).toHaveLength(1);
    } finally {
      posts.restore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("queues one sign-off, blocks offline rejection, and replays from the safety tab", async () => {
    const fixture = setup();
    const entry = seedEntry(fixture, "practical-offline");
    const db = freshDb();
    const scope = { tenantId: tenant, userId: fixture.as.userId };
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const posts = observePosts();
    try {
      renderApp(route, { as: fixture.as, modules: MODULES, db });
      await pickLearner(fixture);
      const signOff = await screen.findByRole("button", { name: "Sign off" });
      await waitFor(() => expect(signOff).toBeEnabled(), T);

      online.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(
        await screen.findByText("Previously loaded lab information is available offline."),
      ).toBeInTheDocument();
      expect(await screen.findByText("Connect to save")).toBeInTheDocument();
      const reject = await screen.findByRole("button", { name: "Reject" });
      expect(reject).toBeDisabled();
      fireEvent.click(reject);
      expect(posts.calls(`/${entry.id}/reject`)).toHaveLength(0);

      fireEvent.click(signOff);
      fireEvent.click(signOff);
      expect(await screen.findByText(queuedText)).toBeInTheDocument();
      expect(signOff).toBeDisabled();
      await act(async () => {
        const rows = await listOutbox(db, scope);
        expect(rows.filter((row) => row.operation === "practical.signOff")).toHaveLength(1);
      });
      expect(posts.calls(`/${entry.id}/sign-off`)).toHaveLength(0);

      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Safety & equipment" }));
      online.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      await waitFor(() => expect(posts.calls(`/${entry.id}/sign-off`)).toHaveLength(1), T);
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Practical sign-off" }));
      expect(await screen.findByText("Signed off", {}, T)).toBeInTheDocument();
      expect(posts.calls(`/${entry.id}/sign-off`)).toHaveLength(1);
    } finally {
      posts.restore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });
});
