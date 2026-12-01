import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ThemeSummaries } from "./ThemeSummaries";

const faculty = mockDb.surveys.find((row) => row.kind === "faculty_feedback")!;

describe("ThemeSummaries", () => {
  it("labels a draft AI summary and shows themes with sentiment, never quotes", async () => {
    const quotes = mockDb.surveyResponses.flatMap((row) => row.answers.map((a) => a.text));
    signInAs(persona(TENANT.northbridge, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <ThemeSummaries survey={faculty} />
      </AppProviders>,
    );
    expect(await screen.findByText("AI summary")).toBeInTheDocument();
    expect(screen.getByText("Draft — not published")).toBeInTheDocument();
    expect(screen.getByText("Based on 5 responses")).toBeInTheDocument();
    const themes = screen.getByRole("list", { name: "Themes" });
    expect(within(themes).getByText("Negative")).toBeInTheDocument();
    for (const quote of quotes)
      if (quote) expect(screen.queryByText(quote, { exact: false })).not.toBeInTheDocument();
  });
});
