import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FigureCard } from "./FigureCard";

describe("FigureCard", () => {
  it("shows the figure, its change in words, the last update and the warning", () => {
    render(
      <FigureCard
        label="Absences"
        value="36"
        change={{ direction: "up", text: "4 more than last week", tone: "negative" }}
        updated="Updated 09:30"
        incomplete="Two registers are open"
      />,
    );
    expect(screen.getByRole("heading", { name: "Absences" })).toBeInTheDocument();
    expect(screen.getByText("36")).toHaveClass("text-number-lg");
    const change = screen.getByText("4 more than last week");
    expect(change).toHaveClass("text-danger-text");
    expect(change.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Updated 09:30")).toBeInTheDocument();
    expect(screen.getByText("Two registers are open")).toBeInTheDocument();
  });

  it("shows a long amount smaller, so that the number does not break", () => {
    render(<FigureCard label="Overdue fees" value="₹4,38,27,154.50" />);
    expect(screen.getByText("₹4,38,27,154.50")).toHaveClass("text-section-title");
  });

  it("keeps the label and hides the figure while loading", () => {
    render(<FigureCard label="Absences" value="36" loading />);
    expect(screen.getByRole("heading", { name: "Absences" })).toBeInTheDocument();
    expect(screen.queryByText("36")).not.toBeInTheDocument();
  });

  it("does not dress a text up as a figure", () => {
    render(<FigureCard label="Absences" value="No data" empty />);
    expect(screen.getByText("No data")).not.toHaveClass("text-number-lg");
  });
});
