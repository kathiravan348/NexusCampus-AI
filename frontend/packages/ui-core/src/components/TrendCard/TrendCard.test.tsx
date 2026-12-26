import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComparisonCard } from "../ComparisonCard/ComparisonCard";
import { TrendCard } from "./TrendCard";

const props = {
  title: "Attendance",
  chartLabel: "Attendance by month",
  tableLabel: "Show the numbers",
  columns: ["Month", "Attendance"] as const,
  emptyText: "No data yet",
  points: [
    { label: "June", value: 91, valueText: "91%" },
    { label: "July", value: 94, valueText: "94%" },
  ],
};

describe.each([
  ["TrendCard", TrendCard],
  ["ComparisonCard", ComparisonCard],
])("%s", (_name, Part) => {
  it("gives every number of the chart in a table too", () => {
    render(<Part {...props} updated="Updated 09:30" />);
    expect(screen.getByRole("img", { name: "Attendance by month" })).toBeInTheDocument();
    expect(screen.getByText("Show the numbers")).toBeInTheDocument();
    const table = document.querySelector("table") as HTMLElement;
    expect(within(table).getByText("June")).toBeInTheDocument();
    expect(within(table).getByText("94%")).toBeInTheDocument();
    expect(screen.getByText("Updated 09:30")).toBeInTheDocument();
  });

  it("says that there is no data instead of drawing an empty chart", () => {
    render(<Part {...props} points={[]} />);
    expect(screen.getByText("No data yet")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows a placeholder while loading", () => {
    render(<Part {...props} loading />);
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
