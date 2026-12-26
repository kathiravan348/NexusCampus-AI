import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AttentionList } from "./AttentionList";

describe("AttentionList", () => {
  it("names the work, the reason, the number and the urgency in words", () => {
    render(
      <AttentionList
        title="Needs attention"
        emptyText="Nothing is waiting"
        items={[
          {
            id: "leave",
            title: <a href="/leave">Decide leave</a>,
            reason: "Oldest from Monday",
            count: "3",
            urgency: "critical",
            urgencyText: "Overdue",
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Decide leave" })).toHaveAttribute("href", "/leave");
    expect(screen.getByText("Oldest from Monday")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toHaveClass("text-danger-text");
  });

  it("says when nothing is waiting, with the warning that data is missing", () => {
    render(
      <AttentionList
        title="Needs attention"
        emptyText="Nothing is waiting"
        items={[]}
        incomplete="Fees could not be checked"
      />,
    );
    expect(screen.getByText("Nothing is waiting")).toBeInTheDocument();
    expect(screen.getByText("Fees could not be checked")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
