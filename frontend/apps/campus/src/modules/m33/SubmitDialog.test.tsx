import { TENANT } from "@nexus/mocks";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SubmitDialog } from "./SubmitDialog";

it("shows both counts and keeps cancellation separate from confirmation", async () => {
  signInAs(persona(TENANT.riverside, "learner"));
  const cancel = vi.fn();
  const confirm = vi.fn();
  render(
    <AppProviders db={freshDb()}>
      <SubmitDialog unanswered={2} flagged={1} onCancel={cancel} onConfirm={confirm} />
    </AppProviders>,
  );
  const dialog = await screen.findByRole("dialog", { name: "Submit this test?" });
  expect(within(dialog).getByText("Unanswered questions: 2")).toBeVisible();
  expect(within(dialog).getByText("Flagged questions: 1")).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm submission" }));
  expect(confirm).toHaveBeenCalledOnce();
});
