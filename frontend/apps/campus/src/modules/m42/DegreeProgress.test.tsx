import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DegreeProgress } from "./DegreeProgress";

describe("DegreeProgress", () => {
  it("shows an unmet rule, open milestones and reviewed AI advice", async () => {
    const reviewed = mockDb.pathAdvice.find((row) => row.status === "reviewed")!;
    signInAs(persona(TENANT.northbridge, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DegreeProgress />
      </AppProviders>,
    );
    fireEvent.change(await screen.findByLabelText(/^(Learner|Student)$/), {
      target: { value: reviewed.learnerId },
    });
    expect(await screen.findByText(reviewed.suggestions[0]!.reason)).toBeInTheDocument();
    expect(screen.getByText(/^Reviewed by an advisor on /)).toBeInTheDocument();
    expect(screen.getByText("Not met")).toBeInTheDocument();
    expect(screen.getByText("Not yet eligible to graduate")).toBeInTheDocument();
    expect(screen.getByText("12 of 18 credits earned")).toBeInTheDocument();
    expect(screen.getByText("GPA 3.6 of 4")).toBeInTheDocument();
    expect(screen.getByText(/^Examiner response — due on /)).toBeInTheDocument();
    expect(screen.getByText(/^Literature review — done on /)).toBeInTheDocument();
  });
});
