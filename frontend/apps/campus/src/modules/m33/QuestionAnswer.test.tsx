import type { QuestionDelivery, TestAnswerInput } from "@nexus/contracts";
import { TENANT } from "@nexus/mocks";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { QuestionAnswer } from "./QuestionAnswer";

const empty: TestAnswerInput = {
  selectedOptionIds: [],
  textAnswer: null,
  numericAnswer: null,
  flagged: false,
};

function setup(kind: QuestionDelivery["kind"], change = vi.fn()) {
  const item: QuestionDelivery = {
    id: "question",
    kind,
    stem: "<b>Question</b>",
    language: "en",
    maxPoints: 2,
    negativePoints: 0,
    options: [
      { id: "a", text: "<em>First</em>" },
      { id: "b", text: "Second" },
    ],
  };
  function Editor() {
    const [answer, setAnswer] = useState(empty);
    return (
      <QuestionAnswer
        item={item}
        answer={answer}
        disabled={false}
        onChange={(next, debounce) => {
          setAnswer(next);
          change(next, debounce);
        }}
      />
    );
  }
  signInAs(persona(TENANT.riverside, "learner"));
  render(
    <AppProviders db={freshDb()}>
      <Editor />
    </AppProviders>,
  );
  return change;
}

describe("QuestionAnswer", () => {
  it.each(["single_choice", "multiple_choice", "true_false"] as const)(
    "saves %s options by ID and displays literal text",
    async (kind) => {
      const changed = setup(kind);
      const role = kind === "multiple_choice" ? "checkbox" : "radio";
      fireEvent.click(await screen.findByRole(role, { name: "<em>First</em>" }));
      fireEvent.click(screen.getByRole(role, { name: "Second" }));
      expect(changed).toHaveBeenLastCalledWith(
        { ...empty, selectedOptionIds: kind === "multiple_choice" ? ["a", "b"] : ["b"] },
        undefined,
      );
      expect(screen.getByText("<b>Question</b>")).not.toContainHTML("<b>Question</b>");
    },
  );

  it.each(["short_text", "essay"] as const)(
    "accepts keyboard input for %s and requests a debounced save",
    async (kind) => {
      const changed = setup(kind);
      const field = await screen.findByRole("textbox", { name: "<b>Question</b>" });
      field.focus();
      expect(field).toHaveFocus();
      fireEvent.keyDown(field, { key: "x" });
      fireEvent.input(field, { target: { value: "x" }, inputType: "insertText", data: "x" });
      fireEvent.keyUp(field, { key: "x" });
      expect(changed).toHaveBeenCalledWith({ ...empty, textAnswer: "x" }, true);
    },
  );

  it("parses a grouped decimal, rejects invalid input without echoing it, and accepts an empty answer", async () => {
    const changed = setup("numeric");
    const field = await screen.findByRole("textbox", { name: "<b>Question</b>" });
    fireEvent.change(field, { target: { value: "1,234.5" } });
    expect(changed).toHaveBeenCalledWith({ ...empty, numericAnswer: 1234.5 }, undefined);
    fireEvent.change(field, { target: { value: "private invalid answer" } });
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid number.");
    expect(screen.getByRole("alert")).not.toHaveTextContent("private invalid answer");
    expect(changed).toHaveBeenCalledTimes(1);
    fireEvent.change(field, { target: { value: "" } });
    expect(changed).toHaveBeenLastCalledWith(empty, undefined);
  });

  it("can accept the delivered order or move an option in either direction", async () => {
    const changed = setup("order");
    fireEvent.click(await screen.findByRole("button", { name: "Use this order" }));
    expect(changed).toHaveBeenLastCalledWith(
      { ...empty, selectedOptionIds: ["a", "b"] },
      undefined,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move Second up" }));
    expect(changed).toHaveBeenLastCalledWith(
      { ...empty, selectedOptionIds: ["b", "a"] },
      undefined,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move Second down" }));
    expect(changed).toHaveBeenLastCalledWith(
      { ...empty, selectedOptionIds: ["a", "b"] },
      undefined,
    );
  });
});
