import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { TemplateList } from "./TemplateList";

describe("TemplateList", () => {
  it("shows each template's kind, format, validity and criteria", async () => {
    signInAs(persona(TENANT.northbridge, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <TemplateList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Credential templates" });
    const micro = within(list)
      .getByText("Foundations of Programming Micro-Credential")
      .closest("li")!;
    expect(within(micro).getByText("Micro-credential")).toBeInTheDocument();
    expect(
      within(micro).getByText("W3C verifiable credential · Valid for 36 months"),
    ).toBeInTheDocument();
    expect(within(micro).getByText(/^Criteria: Earn at least 75%/)).toBeInTheDocument();
    const diploma = within(list)
      .getByText("Bachelor of Science in Computer Science")
      .closest("li")!;
    expect(within(diploma).getByText(/Does not expire$/)).toBeInTheDocument();
  });
});
