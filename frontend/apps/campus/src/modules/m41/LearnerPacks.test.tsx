import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { LearnerPacks } from "./LearnerPacks";

describe("LearnerPacks", () => {
  it("shows shared AI feedback with its focus points and a refunded pack", async () => {
    const shared = mockDb.practiceFeedback.find((row) => row.status === "shared")!;
    const refunded = mockDb.packPurchases.find((row) => row.status === "refunded")!;
    signInAs(persona(TENANT.harmony, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <LearnerPacks />
      </AppProviders>,
    );
    const picker = await screen.findByLabelText("Learner");
    fireEvent.change(picker, { target: { value: shared.learnerId } });
    expect(await screen.findByText(shared.feedback)).toBeInTheDocument();
    expect(screen.getByText("AI feedback")).toBeInTheDocument();
    expect(screen.getByText(shared.focusPoints[0]!)).toBeInTheDocument();
    expect(screen.getByText("Distinction")).toBeInTheDocument();
    expect(screen.getByText("Result pending")).toBeInTheDocument();
    expect(screen.getAllByText("Institution exam", { exact: false })).toHaveLength(2);

    fireEvent.change(picker, { target: { value: refunded.learnerId } });
    expect(await screen.findByText("Refunded")).toBeInTheDocument();
    expect(screen.getByText("0 of 4 sessions used")).toBeInTheDocument();
    expect(screen.getByText("No level exams.")).toBeInTheDocument();
    expect(screen.getByText("No practice feedback.")).toBeInTheDocument();
  });
});
