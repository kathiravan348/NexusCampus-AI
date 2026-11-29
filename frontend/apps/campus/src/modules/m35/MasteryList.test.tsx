import { mockDb, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { MasteryList } from "./MasteryList";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "@nexus/mocks/node";

const tenant = TENANT.riverside;
function openView() {
  const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });

  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MasteryList spaceId={path.courseSpaceId} staff />
    </AppProviders>,
  );
  return path;
}
describe("MasteryList", () => {
  it("shows the level, localized percentage, evidence and update for the selected learner", async () => {
    const path = openView();
    const row = mockDb.masteryRecords.find((record) => record.learnerId === path.learnerId)!;
    expect(await screen.findByRole("option", { name: "Mia Bennett" })).toBeInTheDocument();
    const percentage = new Intl.NumberFormat("en", {
      style: "percent",
      maximumFractionDigits: 2,
    }).format(row.scoreBps / 10000);
    expect(await screen.findByText("Score " + percentage)).toBeInTheDocument();
    expect(screen.getByText("Evidence count " + row.evidenceCount)).toBeInTheDocument();
    expect(screen.getByText(/^Updated /)).toHaveAttribute("datetime", row.updatedAt);
    const levels = {
      not_started: "Not started",
      emerging: "Emerging",
      developing: "Developing",
      secure: "Secure",
      mastered: "Mastered",
    };
    expect(screen.getByText(levels[row.level])).toBeInTheDocument();
  });
  it("recovers from a failed read and shows an empty space", async () => {
    server.use(
      http.get(
        "*/api/v1/mastery",
        () =>
          HttpResponse.json(
            { error: { code: "internal", message: "Unavailable" } },
            { status: 500 },
          ),
        { once: true },
      ),
    );
    mockDb.masteryRecords = [];
    openView();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No mastery records yet")).toBeInTheDocument();
  });
});
