import { TENANT } from "@nexus/mocks";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../App";
import { manyLearners } from "../test/manyLearners";
import { freshDb, persona, signInAs } from "../test/renderApp";
import { LearnerChecks } from "./PeopleChecks";

function Harness({ onChange, max }: { onChange: (ids: string[]) => void; max: number }) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <LearnerChecks
      legend="Learners"
      value={ids}
      max={max}
      onChange={(next) => {
        setIds(next);
        onChange(next);
      }}
    />
  );
}

function show(max = 5) {
  const onChange = vi.fn();
  signInAs(persona(TENANT.riverside, "admin"));
  render(
    <AppProviders db={freshDb()}>
      <Harness onChange={onChange} max={max} />
    </AppProviders>,
  );
  return onChange;
}

describe("LearnerChecks (NEX-892)", () => {
  it("shows check boxes in a small institution and stops at the most allowed", async () => {
    const onChange = show(1);
    const box = await screen.findByRole("checkbox", { name: "Oliver Bennett" });
    fireEvent.click(box);
    expect(onChange).toHaveBeenLastCalledWith([expect.any(String)]);
    expect(screen.getByRole("checkbox", { name: "Mia Bennett" })).toBeDisabled();
    fireEvent.click(box);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("finds learners by typing among many and takes them out again", async () => {
    manyLearners();
    const onChange = show();
    await waitFor(() => expect(screen.getByRole("combobox").tagName).toBe("INPUT"));
    const field = screen.getByRole("combobox", { name: "Learners" });
    for (const n of [117, 118]) {
      fireEvent.change(field, { target: { value: `many ${n}` } });
      fireEvent.click(await screen.findByRole("option", { name: `Many ${n} M-${n}` }));
    }
    expect(onChange).toHaveBeenLastCalledWith(["lrn-m117", "lrn-m118"]);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Many 117 · M-117" }));
    expect(onChange).toHaveBeenLastCalledWith(["lrn-m118"]);
  });
});
