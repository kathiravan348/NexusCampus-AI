import type { StatutoryReturnRun } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/archive";
const T = { timeout: 5000 } as const;
const period = "M88 test period";
const reference = "Private authority reference";
const note = "Private decision note";

function setup() {
  const as = persona(tenant, "admin");
  const user = mockDb.users.find((row) => row.id === as.userId)!;
  const staff = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenant && row.kind === "staff" && row.personId === user.personId,
  )!;
  Object.assign(staff, { effectiveFrom: "2020-01-01", effectiveTo: null, status: "active" });
  const institution = mockDb.institutions.find((row) => row.tenantId === tenant)!;
  const pack = mockDb.statutoryReturnPacks.find((row) =>
    row.institutionTypes.includes(institution.type),
  )!;
  Object.assign(pack, { effectiveFrom: "2020-01-01", effectiveTo: "2099-12-31" });
  return { as, staff, institution, pack };
}

function seedRun(fixture: ReturnType<typeof setup>, status: "draft" | "ready" | "submitted") {
  const at = "2025-02-03T03:30:00Z";
  const run: StatutoryReturnRun = {
    id: `run-test-${status}`,
    tenantId: tenant,
    institutionId: fixture.institution.id,
    packId: fixture.pack.id,
    periodLabel: period,
    status,
    preparedByStaffProfileId: fixture.staff.id,
    errorCount: 0,
    warningCount: 0,
    outputFileId: status === "draft" ? null : "test-output-file",
    submittedByStaffProfileId: status === "submitted" ? fixture.staff.id : null,
    submittedAt: status === "submitted" ? at : null,
    authorityReference: null,
    rejectionNote: null,
    createdAt: at,
    updatedAt: at,
  };
  mockDb.statutoryReturnRuns.push(run);
  return run;
}

function observePosts() {
  const fetch = vi.spyOn(globalThis, "fetch");
  return {
    restore: () => fetch.mockRestore(),
    calls: () =>
      fetch.mock.calls.filter(([request, init]) => {
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        const url = request instanceof Request ? request.url : String(request);
        return method === "POST" && /\/statutory-return-runs|\/archive-records/.test(url);
      }),
  };
}

function goOffline() {
  const getter = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  return () => {
    getter.mockRestore();
    act(() => window.dispatchEvent(new Event("online")));
  };
}

async function startForm(packId: string) {
  const trigger = await screen.findByRole("button", { name: "Start a run" }, T);
  await waitFor(() => expect(trigger).toBeEnabled(), T);
  fireEvent.click(trigger);
  const dialog = within(await screen.findByRole("dialog", { name: "Start a run" }, T));
  fireEvent.change(dialog.getByRole("combobox", { name: "Return pack" }), {
    target: { value: packId },
  });
  fireEvent.change(dialog.getByRole("textbox", { name: "Reporting period" }), {
    target: { value: period },
  });
  return dialog;
}

async function openRun() {
  const label = await screen.findByText(`Reporting period: ${period}`, {}, T);
  const row = within(label.closest("li")!);
  fireEvent.click(row.getByRole("button", { name: "View details" }));
  return row;
}

async function openArchiveRecord(legalHold = false) {
  const record = mockDb.archiveRecords.find(
    (row) => row.tenantId === tenant && row.retentionState !== "crypto_shredded",
  )!;
  Object.assign(record, { legalHold, legalHoldNote: legalHold ? note : null });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Archive" }, T));
  const heading = await screen.findByRole("heading", { name: record.title }, T);
  const row = within(heading.closest("li")!);
  fireEvent.click(row.getByRole("button", { name: "View details" }));
  return { record, row };
}

function expectPrivate(...values: string[]) {
  for (const status of screen.getAllByRole("status")) {
    for (const value of values) expect(status).not.toHaveTextContent(value);
  }
}

describe("M88 online-only writes", () => {
  it("starts and validates one draft, then records submission and rejection", async () => {
    const fixture = setup();
    const posts = observePosts();
    try {
      const { router } = renderApp(route, { as: fixture.as, modules: MODULES });
      const dialog = await startForm(fixture.pack.id);
      const create = dialog.getByRole("button", { name: "Create draft" });
      fireEvent.click(create);
      fireEvent.click(create);
      expect(await screen.findByText("Return draft created.", {}, T)).toBeVisible();
      expect(posts.calls()).toHaveLength(1);

      const row = await openRun();
      fireEvent.click(await row.findByRole("button", { name: "Validate" }, T));
      expect(await row.findByText("Ready", {}, T)).toBeVisible();
      expect(await row.findByText("No validation issues", {}, T)).toBeVisible();

      const submit = await row.findByRole("button", { name: "Record submission" }, T);
      fireEvent.click(submit);
      let confirm = within(await screen.findByRole("dialog", { name: "Record submission" }, T));
      expect(confirm.getByText(/The app sends nothing to the authority/)).toBeVisible();
      expect(posts.calls()).toHaveLength(2);
      fireEvent.click(confirm.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(submit).toHaveFocus(), T);
      fireEvent.click(submit);
      confirm = within(await screen.findByRole("dialog", { name: "Record submission" }, T));
      fireEvent.change(confirm.getByRole("textbox", { name: "Authority reference (optional)" }), {
        target: { value: reference },
      });
      fireEvent.click(confirm.getByRole("button", { name: "Confirm" }));
      expect(await row.findByText("Submitted", {}, T)).toBeVisible();
      expect(await row.findByText("Submission recorded.", {}, T)).toBeVisible();
      expect(
        row.queryByRole("button", { name: /Validate|Record submission/ }),
      ).not.toBeInTheDocument();

      fireEvent.click(await row.findByRole("button", { name: "Record outcome" }, T));
      const outcome = within(await screen.findByRole("dialog", { name: "Record outcome" }, T));
      fireEvent.change(outcome.getByRole("combobox", { name: "Authority outcome" }), {
        target: { value: "rejected" },
      });
      const save = outcome.getByRole("button", { name: "Confirm" });
      fireEvent.click(save);
      expect(
        await outcome.findByText("Enter a rejection note of 1 to 1000 characters.", {}, T),
      ).toBeVisible();
      expect(posts.calls()).toHaveLength(3);
      fireEvent.change(outcome.getByRole("textbox", { name: "Rejection note" }), {
        target: { value: note },
      });
      fireEvent.click(save);
      expect(await row.findByText("Rejected", {}, T)).toBeVisible();
      expect(await row.findByText("Authority outcome recorded.", {}, T)).toBeVisible();
      expect(posts.calls()).toHaveLength(4);
      expect(mockDb.statutoryReturnRuns.find((run) => run.periodLabel === period)).toMatchObject({
        authorityReference: reference,
        rejectionNote: note,
        status: "rejected",
      });
      expect(router.state.location.pathname).toBe(route);
      expect(router.state.location.search).toBe("");
      expectPrivate(note, reference);
    } finally {
      posts.restore();
    }
  });

  it("shows validation issues and a localized duplicate-period conflict", async () => {
    const fixture = setup();
    const run = seedRun(fixture, "draft");
    mockDb.statutoryReturnIssues.push({
      id: "m88-test-issue",
      tenantId: tenant,
      runId: run.id,
      severity: "error",
      kind: "missing",
      fieldKey: "student_count",
      recordRef: { entity: "learner", id: "validation-record" },
      message: "Private service text",
      resolvedByStaffProfileId: null,
      resolvedAt: null,
      createdAt: run.createdAt,
    });
    renderApp(route, { as: fixture.as, modules: MODULES });
    const row = await openRun();
    fireEvent.click(await row.findByRole("button", { name: "Validate" }, T));
    expect(await row.findByText("Needs fixes", {}, T)).toBeVisible();
    const issues = await row.findByRole("list", { name: "Validation issues" }, T);
    expect(issues).toHaveTextContent("Field: student_count");
    expect(issues).toHaveTextContent("Record type: Learner");
    expect(issues).not.toHaveTextContent("Private service text");

    const dialog = await startForm(fixture.pack.id);
    fireEvent.click(dialog.getByRole("button", { name: "Create draft" }));
    expect(await dialog.findByRole("alert", {}, T)).toHaveTextContent(
      "This change conflicts with an existing record.",
    );
  });

  it("places and lifts a legal hold after confirmation", async () => {
    const { as } = setup();
    const posts = observePosts();
    try {
      renderApp(route, { as, modules: MODULES });
      const { record, row } = await openArchiveRecord();
      const place = await row.findByRole("button", { name: "Place legal hold" }, T);
      fireEvent.click(place);
      const dialog = within(await screen.findByRole("dialog", { name: "Place legal hold" }, T));
      const confirm = dialog.getByRole("button", { name: "Confirm" });
      fireEvent.click(confirm);
      expect(
        await dialog.findByText("Enter a legal hold note of 1 to 300 characters.", {}, T),
      ).toBeVisible();
      expect(posts.calls()).toHaveLength(0);
      fireEvent.change(dialog.getByRole("textbox", { name: "Legal hold note" }), {
        target: { value: note },
      });
      fireEvent.click(confirm);
      expect(await row.findByText("Legal hold placed.", {}, T)).toBeVisible();
      expect(row.getByText("Legal hold")).toBeVisible();
      const lift = await row.findByRole("button", { name: "Lift legal hold" }, T);
      await waitFor(() => expect(lift).toHaveFocus(), T);
      fireEvent.click(lift);
      const release = within(await screen.findByRole("dialog", { name: "Lift legal hold" }, T));
      expect(posts.calls()).toHaveLength(1);
      fireEvent.click(release.getByRole("button", { name: "Confirm" }));
      expect(await row.findByText("Legal hold lifted.", {}, T)).toBeVisible();
      expect(row.queryByText("Legal hold")).not.toBeInTheDocument();
      expect(posts.calls()).toHaveLength(2);
      expectPrivate(note, record.title);
    } finally {
      posts.restore();
    }
  });

  it.each([
    ["draft", "Validate"],
    ["ready", "Record submission"],
    ["submitted", "Record outcome"],
  ] as const)("blocks start and the %s run action offline", async (status, label) => {
    const fixture = setup();
    seedRun(fixture, status);
    renderApp(route, { as: fixture.as, modules: MODULES });
    const start = await screen.findByRole("button", { name: "Start a run" }, T);
    await waitFor(() => expect(start).toBeEnabled(), T);
    const row = await openRun();
    const write = await row.findByRole("button", { name: label }, T);
    await expectOfflineWrites([start, write]);
  });

  it.each([false, true])("blocks the legal-hold action offline (held: %s)", async (held) => {
    const { as } = setup();
    renderApp(route, { as, modules: MODULES });
    const { row } = await openArchiveRecord(held);
    const label = held ? "Lift legal hold" : "Place legal hold";
    const write = await row.findByRole("button", { name: label }, T);
    await expectOfflineWrites([write]);
  });
});

async function expectOfflineWrites(buttons: readonly HTMLElement[]) {
  const posts = observePosts();
  const reconnect = goOffline();
  try {
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription("Connect to save");
      fireEvent.click(button);
    }
    expect(posts.calls()).toHaveLength(0);
  } finally {
    reconnect();
    posts.restore();
  }
}
