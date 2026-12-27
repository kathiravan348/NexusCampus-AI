import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../App";
import { freshDb, persona, signInAs } from "../test/renderApp";
import { LearnerField } from "./PersonField";

function Harness({ onChange }: { onChange: (id: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <LearnerField
      label="Learner"
      value={value}
      onChange={(id) => {
        setValue(id);
        onChange(id);
      }}
    />
  );
}

function show(onChange: (id: string) => void) {
  signInAs(persona(TENANT.riverside, "admin"));
  render(
    <AppProviders db={freshDb()}>
      <Harness onChange={onChange} />
    </AppProviders>,
  );
}

describe("LearnerField (NEX-891)", () => {
  it("is a plain drop-down in a small institution", async () => {
    const onChange = vi.fn();
    show(onChange);
    const option = await screen.findByRole("option", { name: "Oliver Bennett" });
    const field = screen.getByRole("combobox", { name: "Learner" });
    expect(field.tagName).toBe("SELECT");
    fireEvent.change(field, { target: { value: option.getAttribute("value") } });
    expect(onChange).toHaveBeenCalledWith(option.getAttribute("value"));
  });

  it("finds by typing among many and shows the number beside the name", async () => {
    const base = mockDb.learners.find((row) => row.tenantId === TENANT.riverside)!;
    const person = mockDb.people.find((row) => row.id === base.personId)!;
    for (let n = 0; n < 120; n++) {
      mockDb.people.push({
        ...person,
        id: `per-m${n}`,
        legalName: `Many ${n}`,
        preferredName: null,
      });
      mockDb.learners.push({
        ...base,
        id: `lrn-m${n}`,
        personId: `per-m${n}`,
        learnerNumber: `M-${n}`,
      });
    }
    const onChange = vi.fn();
    show(onChange);
    await waitFor(() => expect(screen.getByRole("combobox").tagName).toBe("INPUT"));
    const field = screen.getByRole("combobox", { name: "Learner" });
    fireEvent.change(field, { target: { value: "many 11" } });
    const list = screen.getByRole("listbox", { name: "Learner" });
    await waitFor(() => expect(within(list).getAllByRole("option").length).toBeLessThan(20));
    fireEvent.click(await screen.findByRole("option", { name: "Many 117 M-117" }));
    expect(onChange).toHaveBeenLastCalledWith("lrn-m117");
    await waitFor(() => expect(field).toHaveValue("Many 117"));
  });
});
