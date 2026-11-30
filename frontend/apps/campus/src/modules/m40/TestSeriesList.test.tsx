import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { TestSeriesList } from "./TestSeriesList";

describe("TestSeriesList", () => {
  it("shows each series' status and test count and opens one", async () => {
    signInAs(persona(TENANT.apex, "teacher"));
    const onOpen = vi.fn();
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <TestSeriesList onOpen={onOpen} />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Test series" });
    const practice = within(list).getByText("Engineering Entrance Practice").closest("li")!;
    expect(within(practice).getByText("Running")).toBeInTheDocument();
    expect(within(practice).getByText("2 tests")).toBeInTheDocument();
    expect(
      within(practice).getByText("AX-PRACTICE · Engineering entrance practice"),
    ).toBeInTheDocument();
    fireEvent.click(within(practice).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ code: "AX-PRACTICE" }));
  });
});
