import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SeriesChart, type ChartPoint } from "./SeriesChart";

const points: readonly ChartPoint[] = [
  { label: "A", value: 50, valueText: "50" },
  { label: "B", value: 25, valueText: "25" },
  { label: "C", value: 0, valueText: "0" },
];

describe("SeriesChart", () => {
  it("draws bars in proportion to the highest value", () => {
    const { container } = render(<SeriesChart kind="bar" points={points} label="Bars" />);
    expect(screen.getByRole("img", { name: "Bars" })).toBeInTheDocument();
    const widths = [...container.querySelectorAll<HTMLElement>("[data-bar]")].map(
      (bar) => bar.style.width,
    );
    expect(widths).toEqual(["100%", "50%", "0%"]);
  });

  it("draws one line through every point", () => {
    const { container } = render(<SeriesChart kind="line" points={points} label="Line" />);
    expect(container.querySelector("polyline")).toHaveAttribute("points", "0,2 50,21 100,40");
  });

  it("gives each part of a pie its share, one after the other", () => {
    const { container } = render(
      <SeriesChart kind="pie" points={points.slice(0, 2)} label="Pie" />,
    );
    const [first, second] = container.querySelectorAll("circle");
    expect(first?.getAttribute("stroke-dasharray")).toMatch(/^66\.6\d* 100$/);
    expect(second?.getAttribute("stroke-dashoffset")).toMatch(/^-66\.6/);
  });

  it("shows one number, and nothing without points", () => {
    const { container, rerender } = render(
      <SeriesChart kind="kpi" points={points.slice(0, 1)} label="Number" />,
    );
    expect(screen.getByText("50")).toBeInTheDocument();
    rerender(<SeriesChart kind="kpi" points={[]} label="Number" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("does not break when every value is zero", () => {
    const zero = points.map((point) => ({ ...point, value: 0 }));
    for (const kind of ["bar", "line", "pie"] as const) {
      const { container, unmount } = render(<SeriesChart kind={kind} points={zero} label={kind} />);
      expect(container.innerHTML).not.toContain("NaN");
      unmount();
    }
  });
});
