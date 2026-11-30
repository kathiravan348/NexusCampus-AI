import { LEARNER, TENANT } from "@nexus/mocks";
import { ApiRequestError, createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { DiaryEntryForm, type RecordDiary } from "./DiaryEntryForm";

function renderForm(record: RecordDiary) {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  const onSaved = vi.fn();
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DiaryEntryForm
        learnerId={LEARNER.lsKavya}
        date={date}
        record={record}
        onCancel={vi.fn()}
        onSaved={onSaved}
      />
    </AppProviders>,
  );
  return { onSaved };
}

describe("DiaryEntryForm", () => {
  it("shows only the fields each kind needs and has no health field", async () => {
    renderForm(vi.fn());
    expect(await screen.findByRole("group", { name: "Amount" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Nap" }));
    expect(screen.queryByRole("group", { name: "Amount" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nap ended at")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Nappy" }));
    expect(screen.getByRole("radio", { name: "Wet" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Nap ended at")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Activity" }));
    expect(screen.queryByRole("radio", { name: "Wet" })).not.toBeInTheDocument();
    expect(screen.queryByText(/medic|health|allerg/i)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Share with family" })).not.toBeChecked();
  });

  it("blocks a meal without an amount and counts note characters", async () => {
    const record = vi.fn<RecordDiary>();
    renderForm(record);
    fireEvent.change(await screen.findByLabelText("Time"), { target: { value: "12:00" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
      target: { value: "Hello" },
    });
    expect(screen.getByText("5 of 500 characters")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(await screen.findByText("Choose how much the child had.")).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();
  });

  it("sends a new client id per entry and maps a 422 to field errors without echoing the note", async () => {
    const note = "Private family remark";
    const record = vi.fn<RecordDiary>().mockRejectedValue(
      new ApiRequestError(422, {
        code: "invalid_request",
        message: "Invalid",
        details: [{ path: "occurredAt", message: "Invalid diary entry field" }],
      }),
    );
    renderForm(record);
    fireEvent.click(await screen.findByRole("radio", { name: "Toilet" }));
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "12:00" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: note } });
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Enter a time from the last 7 days, not in the future.");
    expect(alert.textContent).not.toContain(note);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "toilet",
        learnerId: LEARNER.lsKavya,
        deviceId: null,
        note,
        sharedWithFamily: false,
        clientId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      }),
    );
  });
});
