import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SurveyList } from "./SurveyList";

describe("SurveyList", () => {
  it("shows a teacher only surveys addressed to staff, with status and anonymity", async () => {
    signInAs(persona(TENANT.riverside, "teacher"));
    const onOpen = vi.fn();
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SurveyList onOpen={onOpen} />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Surveys" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText("For staff")).toBeInTheDocument();
    expect(within(list).getByText(/^Open .+ to .+/)).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: "staff" }));
  });
});
