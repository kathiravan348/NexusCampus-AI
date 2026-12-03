import { DOUBT, DOUBT_ANSWER, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { DoubtList } from "./DoubtList";

function renderList() {
  signInAs(persona(TENANT.apex, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DoubtList />
    </AppProviders>,
  );
}

async function openDoubt(text: string) {
  await screen.findByRole("list", { name: "Doubts" });
  const item = screen.getByText(text).closest("li")!;
  fireEvent.click(within(item).getByRole("button", { name: "Show answers" }));
  return item;
}

const doubt = (id: string) => mockDb.doubts.find((row) => row.id === id)!;

describe("DoubtList", () => {
  it("filters by status and shows a teacher answer without an AI label", async () => {
    renderList();
    const list = await screen.findByRole("list", { name: "Doubts" });
    expect(within(list).getAllByRole("button", { name: "Show answers" })).toHaveLength(4);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "answered" } });
    const item = screen
      .getByText("Can I find the sum of the roots before factoring?")
      .closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: "Show answers" }));
    expect(await within(item).findByText("Teacher answer")).toBeInTheDocument();
    expect(within(item).queryByText("AI answer")).not.toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Hide answers" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "open" } });
    expect(screen.getByText("When does a quadratic have a repeated root?")).toBeInTheDocument();
  });

  it("answers an open doubt, refuses an empty answer and never echoes the text", async () => {
    renderList();
    const item = await openDoubt("When does a quadratic have a repeated root?");
    fireEvent.click(await within(item).findByRole("button", { name: "Send answer" }));
    expect(
      await within(item).findByText("Write an answer of up to 4000 characters."),
    ).toBeInTheDocument();
    const text = "When the discriminant is zero.";
    fireEvent.change(within(item).getByLabelText(/Your answer/), { target: { value: text } });
    fireEvent.click(within(item).getByRole("button", { name: "Send answer" }));
    expect(await within(item).findByText("Your answer is sent.")).toBeInTheDocument();
    await waitFor(() => expect(doubt(DOUBT.axOpen).status).toBe("answered"));
    expect(await within(item).findByText(text)).toBeInTheDocument();
    expect(mockDb.doubtAnswers.filter((row) => row.doubtId === DOUBT.axOpen)).toHaveLength(1);
  });

  it("marks an unchecked AI answer as checked and closes the doubt after confirming", async () => {
    const index = mockDb.doubtAnswers.findIndex((row) => row.id === DOUBT_ANSWER.axAi);
    mockDb.doubtAnswers[index] = { ...mockDb.doubtAnswers[index]!, verifiedByStaffProfileId: null };
    renderList();
    const item = await openDoubt("Which coefficients belong in the discriminant?");
    fireEvent.click(await within(item).findByRole("button", { name: "Mark as checked" }));
    expect(await within(item).findByText("Checked by a teacher")).toBeInTheDocument();
    expect(within(item).queryByRole("button", { name: "Mark as checked" })).not.toBeInTheDocument();

    fireEvent.click(within(item).getByRole("button", { name: "Close doubt" }));
    expect(
      within(item).getByText("Close this doubt? No more answers can be added."),
    ).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "Yes, continue" }));
    await waitFor(() => expect(doubt(DOUBT.axAiAnswered).status).toBe("closed"));
    await waitFor(() =>
      expect(within(item).queryByRole("button", { name: "Send answer" })).not.toBeInTheDocument(),
    );
  });

  it("shows a closed doubt with no write buttons and disables writes offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderList();
      const closed = await openDoubt("Does dividing both sides by two change the roots?");
      expect(await within(closed).findByText("Teacher answer")).toBeInTheDocument();
      expect(within(closed).queryByRole("button", { name: "Close doubt" })).not.toBeInTheDocument();
      expect(within(closed).queryByRole("button", { name: "Send answer" })).not.toBeInTheDocument();
      const open = await openDoubt("When does a quadratic have a repeated root?");
      expect(await within(open).findByRole("button", { name: "Send answer" })).toBeEnabled();

      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(within(open).getByRole("button", { name: "Send answer" })).toBeDisabled();
      expect(within(open).getByRole("button", { name: "Close doubt" })).toBeDisabled();
      expect(within(open).getAllByText("Connect to save this change.").length).toBeGreaterThan(0);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
