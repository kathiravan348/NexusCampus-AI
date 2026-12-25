import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const TEN = TENANT.littleSteps;
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }));
const save = (scope: ReturnType<typeof within>) =>
  fireEvent.click(scope.getByRole("button", { name: "Save" }));

async function open(as: "admin" | "teacher") {
  const marked = mockDb.assessments.find(
    (row) => row.tenantId === TEN && mockDb.markEntries.some((m) => m.assessmentId === row.id),
  )!;
  const offering = mockDb.subjectOfferings.find((row) => row.id === marked.subjectOfferingId)!;
  renderApp("/gradebook", { as: persona(TEN, as), modules: MODULES });
  type(await screen.findByLabelText("Class group"), offering.classGroupId);
}

it("adds an assessment, opens it and shows the effect of new weights", async () => {
  await open("admin");
  await click("Add assessment");
  const add = await dialog("Add assessment");
  save(add);
  expect(await add.findAllByText("This field is required")).toHaveLength(3);
  type(add.getByLabelText(/^Name/), "Unit nine");
  type(add.getByLabelText(/^Maximum marks/), "20");
  type(add.getByLabelText(/^Weight/), "10");
  save(add);
  await click("Open for marks");
  await screen.findByRole("button", { name: "Start marking" });
  expect(mockDb.assessments.find((row) => row.name === "Unit nine")!.status).toBe("open");

  await click("Change weights");
  const weights = await dialog("Change weights");
  type(weights.getByLabelText("Unit nine"), "101");
  expect(weights.getByText(/at most two decimals/)).toBeInTheDocument();
  type(weights.getByLabelText("Unit nine"), "35.5");
  expect(weights.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.click(weights.getByRole("button", { name: "Show the effect" }));
  expect((await weights.findAllByText(/^New:/)).length).toBeGreaterThan(0);
  save(weights);
  await waitFor(() =>
    expect(mockDb.assessments.find((row) => row.name === "Unit nine")!.weightPercent).toBe(35.5),
  );
});

it("adds a grading scheme whose grades follow each other", async () => {
  await open("admin");
  await click("Add grading scheme");
  const box = await dialog("Add grading scheme");
  type(box.getByLabelText(/^Name/), "Pass or not");
  const grade = (number: number) => within(box.getByRole("group", { name: `Grade ${number}` }));
  for (const [number, code, label, from] of [
    [1, "P", "Pass", "40"],
    [2, "N", "Not yet", "5"],
  ] as const) {
    type(grade(number).getByLabelText(/^Grade/), code);
    type(grade(number).getByLabelText(/^Meaning/), label);
    type(grade(number).getByLabelText(/^From/), from);
  }
  save(box);
  expect(await box.findByText(/One grade must start at 0/)).toBeInTheDocument();
  type(grade(2).getByLabelText(/^From/), "0");
  save(box);
  expect(await screen.findByText("P from 40% · N from 0%")).toBeInTheDocument();
});

it("leaves grading schemes and moderation to the academic head", async () => {
  await open("teacher");
  await screen.findByRole("button", { name: "Add assessment" });
  expect(screen.queryByRole("button", { name: "Add grading scheme" })).not.toBeInTheDocument();
});
