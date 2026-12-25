import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
import { readOldTotals } from "./oldTotals";

const CLASSES = [
  { classGroupId: "a", code: "A, 1", name: "A", learners: 1, balances: [] },
  { classGroupId: "b", code: "B", name: "B", learners: 1, balances: [] },
];

it("reads the old totals and names classes it does not know", () => {
  const head = "\uFEFFLearners,classCode,currency,balanceMinor\r\n";
  expect(readOldTotals(`${head}2,"a, 1",INR,150050\r\n,B,JPY,5\r\n3,,,\r\n1,X,,`, CLASSES)).toEqual(
    {
      totals: { "a|learners": "2", "a|INR": "1500.50", "b|JPY": "5", "|learners": "3" },
      unknown: ["X"],
    },
  );
  for (const wrong of ["classCode,learners\nB,1", `${head}x,B,,`, `${head}1,B,ZZZ,5`, head]) {
    expect(readOldTotals(wrong, CLASSES)).toBeNull();
  }
});

it("compares typed and uploaded totals with this app", async () => {
  const tenant = TENANT.littleSteps;
  renderApp("/import", { as: persona(tenant, "admin"), modules: MODULES });
  const picker = await screen.findByLabelText(/^Academic year/);
  const group = mockDb.classGroups.find((row) => row.tenantId === tenant)!;
  const year = mockDb.calendars.find((row) => row.id === group.academicYearId)!;
  await within(picker).findByRole("option", { name: year.academicYear });
  fireEvent.change(picker, { target: { value: year.id } });
  const box = within(await screen.findByRole("group", { name: new RegExp(`^${group.code} —`) }));
  const size = mockDb.enrolments.filter(
    (row) => row.classGroupId === group.id && row.status === "active",
  ).length;
  const field = box.getByLabelText(/^Learners in the old system/);
  expect(screen.getByText("Nothing entered yet.")).toBeInTheDocument();
  fireEvent.change(field, { target: { value: String(size + 2) } });
  expect(box.getByText("2 less here than in the old system")).toBeInTheDocument();
  expect(screen.getByText("1 difference. Totals entered: 1.")).toBeInTheDocument();
  fireEvent.change(field, { target: { value: String(size) } });
  expect(screen.getByText(/^All entered totals agree/)).toBeInTheDocument();

  const file = new File(
    [`classCode,learners,currency,balanceMinor\n${group.code},${size + 1},,\nNOPE,1,,`],
    "old.csv",
  );
  fireEvent.change(screen.getByLabelText(/^Old totals/), { target: { files: [file] } });
  expect(await screen.findByText(/NOPE/)).toBeInTheDocument();
  expect(box.getByText("1 less here than in the old system")).toBeInTheDocument();
});
