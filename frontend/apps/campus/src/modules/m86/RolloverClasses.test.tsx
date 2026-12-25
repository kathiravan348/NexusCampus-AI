import { TENANT, mockDb } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { RolloverPage } from "./RolloverPage";
import { yearPair } from "./dates";

function open() {
  signInAs(persona(TENANT.littleSteps, "admin"));
  const db = freshDb();
  // One learner left the class after the dry run.
  const run = mockDb.rolloverRuns.find((row) => row.tenantId === TENANT.littleSteps)!;
  const moved = mockDb.promotionDecisions.find(
    (row) => row.runId === run.id && row.action !== "skip",
  )!;
  for (const row of mockDb.enrolments) {
    if (row.learnerId === moved.learnerId) row.status = "withdrawn";
  }
  render(
    <AppProviders
      db={db}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <RolloverPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

it("changes every learner of a class together, asks for an update after a change, and discards", async () => {
  open();
  await screen.findByText("This year: what happens to each class", undefined, { timeout: 5000 });
  const run = mockDb.rolloverRuns.find((row) => row.tenantId === TENANT.littleSteps)!;
  const mine = () => mockDb.promotionDecisions.filter((row) => row.runId === run.id);

  const confirm = await screen.findByRole("button", { name: "Confirm rollover" });
  expect(confirm.hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/changed since this dry run/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Update dry run" }));
  await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));

  const picker = screen.getByLabelText("Show learners of") as HTMLSelectElement;
  fireEvent.change(picker, { target: { value: picker.options[1]!.value } });
  fireEvent.click(await screen.findByLabelText("Select all shown"));
  fireEvent.click(screen.getByRole("button", { name: /Change selected/ }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText(/Action/), { target: { value: "transfer" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save decision" }));
  await waitFor(() => expect(mine().some((row) => row.action === "transfer")).toBe(true));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "Discard dry run" }));
  const sure = await screen.findByRole("dialog", { name: "Discard dry run" });
  fireEvent.click(within(sure).getByRole("button", { name: "Discard dry run" }));
  await waitFor(() => expect(run.status).toBe("discarded"));
});

it("proposes the year that runs today and the one after it", () => {
  const year = (id: string, startsOn: string) => ({ id, startsOn }) as never;
  const years = [year("c", "2027-06-01"), year("a", "2025-06-01"), year("b", "2026-06-01")];
  const pair = yearPair(years, "2026-12-25");
  expect([pair.from?.id, pair.to?.id]).toEqual(["b", "c"]);
});
