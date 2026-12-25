import { CLASS_GROUP, mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const open = (path = "/learners", role: "admin" | "teacher" = "admin") =>
  renderApp(path, { as: persona(TENANT.riverside, role), modules: MODULES });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

async function addDialog() {
  open();
  const button = await screen.findByRole("button", { name: "Add learner" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  const dialog = within(await screen.findByRole("dialog", { name: "Add learner" }));
  const submit = () => fireEvent.click(dialog.getByRole("button", { name: "Add learner" }));
  return { dialog, submit };
}

describe("learners are added, changed and enrolled (M13, NEX-793)", () => {
  it("adds a learner with a class and opens the record", async () => {
    const { dialog, submit } = await addDialog();
    submit();
    expect(await dialog.findAllByText("This field is required")).toHaveLength(3);
    type(dialog.getByLabelText(/^Full legal name/), "Nora Test Lind");
    type(dialog.getByLabelText(/^Date of birth/), "2016-03-04");
    type(dialog.getByLabelText(/^Learner number/), "RV-793");
    type(dialog.getByLabelText(/^Admission date/), "2026-09-01");
    type(dialog.getByLabelText(/^Phone/), "12");
    const group = dialog.getByRole("combobox", { name: /^Class group/ });
    await within(group).findByRole("option", { name: /Year 5 South Section/ });
    type(group, CLASS_GROUP.rvSouthYearFive);
    type(dialog.getByLabelText(/^First day in the class/), "2026-08-01");
    submit();
    expect(await dialog.findByText(/with \+ and the country code/)).toBeInTheDocument();
    type(dialog.getByLabelText(/^Phone/), "+44 1234 567890");
    submit();
    expect(await dialog.findByText(/Choose a day in the academic year/)).toBeInTheDocument();
    type(dialog.getByLabelText(/^First day in the class/), "2026-09-07");
    submit();
    expect(await screen.findByRole("heading", { name: "Nora Test Lind" })).toBeInTheDocument();
    expect(await screen.findByText("Year 5 South Section")).toBeInTheDocument();
    expect(mockDb.people.at(-1)?.phone).toBe("+441234567890");
  });

  it("shows a possible duplicate before it saves", async () => {
    const learner = mockDb.learners.find((row) => row.tenantId === TENANT.riverside)!;
    const person = mockDb.people.find((row) => row.id === learner.personId)!;
    const { dialog, submit } = await addDialog();
    type(dialog.getByLabelText(/^Full legal name/), person.legalName.toUpperCase());
    type(dialog.getByLabelText(/^Date of birth/), person.dateOfBirth!);
    type(dialog.getByLabelText(/^Learner number/), "RV-793");
    const before = mockDb.learners.length;
    submit();
    const link = await dialog.findByRole("link", { name: new RegExp(learner.learnerNumber) });
    expect(link).toHaveAttribute("href", `/learners?learner=${learner.id}`);
    expect(dialog.getByRole("button", { name: "Add learner" })).toBeDisabled();
    expect(mockDb.learners).toHaveLength(before);
    fireEvent.click(dialog.getByRole("checkbox", { name: "This is another person" }));
    submit();
    await waitFor(() => expect(mockDb.learners).toHaveLength(before + 1));
  });

  it("changes a learner, and says why an enrolment is refused", async () => {
    const enrolment = mockDb.enrolments.find(
      (row) => row.classGroupId === CLASS_GROUP.rvSouthYearFive && row.status === "active",
    )!;
    const other = mockDb.learners.find(
      (row) => row.tenantId === TENANT.riverside && row.id !== enrolment.learnerId,
    )!;
    open(`/learners?learner=${enrolment.learnerId}`);
    const edit = await screen.findByRole("button", { name: "Edit" });
    await waitFor(() => expect(edit).toBeEnabled());
    fireEvent.click(edit);
    const dialog = within(await screen.findByRole("dialog", { name: "Edit learner" }));
    type(dialog.getByLabelText(/^Learner number/), other.learnerNumber);
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText("Another learner has this number.")).toBeInTheDocument();
    type(dialog.getByLabelText(/^Learner number/), "RV-NEW");
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("RV-NEW")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Enrol in a class" }));
    const enrol = within(await screen.findByRole("dialog", { name: /^Enrol .+ in a class$/ }));
    const group = enrol.getByRole("combobox", { name: /^Class group/ });
    await within(group).findByRole("option", { name: /Year 5 South Section/ });
    type(group, CLASS_GROUP.rvSouthYearFive);
    fireEvent.click(enrol.getByRole("button", { name: "Enrol" }));
    expect(await enrol.findByText(/already in a class of this program/)).toBeInTheDocument();
  });

  it("confirms leave and offers a return", async () => {
    const record = mockDb.learners.find(
      (r) => r.tenantId === TENANT.riverside && r.status === "enrolled",
    )!;
    open("/learners?learner=" + record.id);
    fireEvent.click(await screen.findByRole("button", { name: "Start leave" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("checkbox"));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "End leave" })).toBeEnabled();
  });
  it("offers nothing to a teacher", async () => {
    open("/learners", "teacher");
    expect(await screen.findByRole("list", { name: /learners/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add learner" })).not.toBeInTheDocument();
  });
});
