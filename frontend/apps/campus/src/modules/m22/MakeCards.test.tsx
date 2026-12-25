import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const office = () => ({ as: persona(TENANT.riverside, "admin"), modules: MODULES });
type Scope = { getByRole: typeof screen.getByRole };
const press = (scope: Scope, name: string | RegExp) =>
  fireEvent.click(scope.getByRole("button", { name }));

it("checks a class, makes its cards, then approves and publishes them together", async () => {
  mockDb.reportCards = [];
  const work = mockDb.assessments.find((row) => row.tenantId === TENANT.riverside)!;
  const offering = mockDb.subjectOfferings.find((row) => row.id === work.subjectOfferingId)!;
  const group = mockDb.classGroups.find((row) => row.id === offering.classGroupId)!;
  mockDb.assessments = [{ ...work, dueOn: null, status: "marking" }];
  const learners = mockDb.enrolments
    .filter((row) => row.classGroupId === group.id)
    .map((row) => row.learnerId);
  const mark = mockDb.markEntries[0]!;
  mockDb.markEntries = [...new Set(learners)].map((learnerId, index) => ({
    ...mark,
    id: `mrk-${index}`,
    tenantId: TENANT.riverside,
    assessmentId: work.id,
    learnerId,
    absent: false,
    marks: work.maxMarks / 2,
  }));

  renderApp("/report-cards", office());
  fireEvent.click(await screen.findByRole("button", { name: "Make report cards" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Class group"), { target: { value: group.id } });
  await dialog.findByRole("option", { name: "Whole year" });
  fireEvent.change(dialog.getByLabelText("Term"), { target: { value: "" } });
  await waitFor(() => expect(dialog.getByLabelText("Grading scheme")).not.toHaveValue(""));
  press(dialog, "Check the class");
  expect(await dialog.findByText(/still has open marks/)).toBeVisible();
  mockDb.assessments = [{ ...work, dueOn: null, status: "published" }];
  press(dialog, "Check the class");
  fireEvent.click(await dialog.findByRole("button", { name: /^Make \d+ card/ }));

  fireEvent.click(await screen.findByRole("button", { name: /^Approve \d+ draft/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Publish \d+ approved card/ }));
  await waitFor(() =>
    expect(mockDb.reportCards.every((row) => row.status === "published")).toBe(true),
  );
  expect(mockDb.reportCards.length).toBeGreaterThan(0);
  expect(await screen.findByRole("group", { name: "Report card" })).toBeVisible();
});

it("writes remarks on a draft and sends an approved card back", async () => {
  const card = mockDb.reportCards.find((row) => row.tenantId === TENANT.riverside)!;
  Object.assign(card, { status: "approved", publishedAt: null });
  renderApp(`/report-cards?card=${card.id}`, office());
  fireEvent.click(await screen.findByRole("button", { name: "Back to draft" }));
  press(within(await screen.findByRole("dialog")), "Back to draft");
  fireEvent.click(await screen.findByRole("button", { name: "Write remarks" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Overall remark"), { target: { value: "Brave work" } });
  press(dialog, "Save");
  expect(await screen.findByText("Brave work")).toBeVisible();
  expect(mockDb.reportCards.find((row) => row.id === card.id)!.status).toBe("draft");
});
