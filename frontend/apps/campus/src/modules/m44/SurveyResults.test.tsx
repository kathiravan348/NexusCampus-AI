import { mockDb, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SurveyResults } from "./SurveyResults";

const faculty = mockDb.surveys.find((row) => row.kind === "faculty_feedback")!;

function mount(ui: ReactNode) {
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </AppProviders>,
  );
}

describe("SurveyResults", () => {
  it("shows teacher feedback results to the staff member it is about", async () => {
    signInAs(persona(TENANT.northbridge, "teacher"));
    mount(<SurveyResults survey={faculty} />);
    expect(await screen.findByText("Average 4.6 of 5")).toBeInTheDocument();
    expect(screen.getByText("5 responses")).toBeInTheDocument();
  });

  it("tells another teacher that only the staff member and their manager see them", async () => {
    signInAs({ ...persona(TENANT.northbridge, "teacher"), userId: USER.nbMarcus });
    mount(<SurveyResults survey={faculty} />);
    expect(
      await screen.findByText("Only the staff member and their manager see these results."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Average /)).not.toBeInTheDocument();
  });
});
