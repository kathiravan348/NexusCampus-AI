import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const office = () => ({ as: persona(TENANT.riverside, "admin"), modules: MODULES });
const press = (scope: { getByRole: typeof screen.getByRole }, name: string | RegExp) =>
  fireEvent.click(scope.getByRole("button", { name }));

function plannedExam() {
  const exam = mockDb.exams.find((row) => row.tenantId === TENANT.riverside)!;
  exam.status = "planned";
  return exam;
}

it("adds an exam and opens it without papers", async () => {
  const exam = plannedExam();
  renderApp(`/exams?exam=${exam.id}`, office());
  fireEvent.click(await screen.findByRole("button", { name: "Add exam" }));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(dialog.getByLabelText(/Academic year/)).not.toHaveValue(""));
  fireEvent.change(dialog.getByLabelText(/Academic year/), {
    target: { value: exam.academicYearId },
  });
  press(dialog, "Save");
  expect((await dialog.findAllByText("This field is required")).length).toBeGreaterThan(0);
  for (const [label, value] of [
    [/Name/, "Second sitting"],
    [/First day/, exam.startsOn],
    [/Last day/, exam.endsOn],
  ] as const) {
    fireEvent.change(dialog.getByLabelText(label), { target: { value } });
  }
  press(dialog, "Save");
  expect(await screen.findByText("No papers for this exam.")).toBeVisible();
  expect(mockDb.exams.some((row) => row.name === "Second sitting")).toBe(true);
});

it("shows what is missing, refuses to finish early and removes a paper", async () => {
  const exam = plannedExam();
  const papers = mockDb.examPapers.filter((row) => row.examId === exam.id);
  mockDb.seatAssignments = [];
  renderApp(`/exams?exam=${exam.id}`, office());
  const missing = "Generate the seating plan: not every learner has a seat.";
  expect(await screen.findAllByText(missing)).toHaveLength(papers.length);
  press(screen, "Make the schedule final");
  expect(await screen.findByText(/The schedule is not ready/)).toBeVisible();
  fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[0]!);
  press(screen, "Remove");
  expect(await screen.findByText(/This paper has re-evaluation requests/)).toBeVisible();
  mockDb.revaluationRequests = [];
  press(screen, "Remove");
  await waitFor(() =>
    expect(mockDb.examPapers.filter((row) => row.examId === exam.id)).toHaveLength(
      papers.length - 1,
    ),
  );
});

it("revokes a hall ticket and makes it valid again", async () => {
  const ticket = mockDb.hallTickets.find((row) => row.tenantId === TENANT.riverside)!;
  ticket.revoked = false;
  renderApp(`/exams?exam=${ticket.examId}`, office());
  const tab = await screen.findByRole("tab", { name: /Hall tickets/ });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  const { ticketNumber } = ticket;
  fireEvent.click(
    await screen.findByRole("button", { name: `Revoke hall ticket ${ticketNumber}` }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: `Restore hall ticket ${ticketNumber}` }),
  );
  expect(
    await screen.findByRole("button", { name: `Revoke hall ticket ${ticketNumber}` }),
  ).toBeVisible();
});
