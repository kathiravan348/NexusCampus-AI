import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CourseCatalogue } from "./CourseCatalogue";

describe("CourseCatalogue", () => {
  it("shows each course's status, ages and packs", async () => {
    signInAs(persona(TENANT.harmony, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CourseCatalogue />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Courses" });
    const piano = within(list).getByText("Piano Studio").closest("li")!;
    expect(within(piano).getByText("Active")).toBeInTheDocument();
    expect(within(piano).getByText("All ages")).toBeInTheDocument();
    expect(
      within(piano).getByText("HM-PIANO · In person · 45 minutes per session"),
    ).toBeInTheDocument();
    expect(within(piano).getByText(/^1 session · valid 14 days · /)).toBeInTheDocument();
    const retired = within(list).getByText("Keyboard Basics").closest("li")!;
    expect(within(retired).getByText("Retired")).toBeInTheDocument();
    expect(within(retired).getByText("No session packs for this course.")).toBeInTheDocument();
  });
});
