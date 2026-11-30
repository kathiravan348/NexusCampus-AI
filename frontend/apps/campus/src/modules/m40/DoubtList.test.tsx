import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { DoubtList } from "./DoubtList";

describe("DoubtList", () => {
  it("filters by status and shows a teacher answer without an AI label", async () => {
    signInAs(persona(TENANT.apex, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DoubtList />
      </AppProviders>,
    );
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
});
