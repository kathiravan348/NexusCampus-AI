import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RequirementList } from "./RequirementList";

describe("RequirementList", () => {
  it("shows each rule's category, credits and subjects", async () => {
    signInAs(persona(TENANT.northbridge, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <RequirementList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Credit rules" });
    const core = within(list).getByText("Computing Core").closest("li")!;
    expect(within(core).getByText("Core")).toBeInTheDocument();
    expect(await within(core).findByText("CS101 — Programming Fundamentals")).toBeInTheDocument();
    const project = within(list).getByText("Honours Capstone").closest("li")!;
    expect(within(project).getByText("Project")).toBeInTheDocument();
    expect(within(project).getByText("CS202 — Computer Systems")).toBeInTheDocument();
  });
});
