import { mockDb, TENANT, USER, roleId } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { TutorSessions } from "./TutorSessions";
import { fireEvent, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "@nexus/mocks/node";
import { describe, expect, it } from "vitest";

const tenant = TENANT.riverside;
function openView() {
  const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });
  mockDb.roles
    .find((role) => role.id === roleId(tenant, "teacher"))!
    .permissions.push("m35.transcript.read");
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TutorSessions spaceId={path.courseSpaceId} />
    </AppProviders>,
  );
  return path;
}

describe("TutorSessions", () => {
  it("shows a flagged transcript, labels the AI answer and displays sources", async () => {
    const session = mockDb.tutorSessions.find((row) => row.tenantId === tenant)!;
    session.flaggedForReview = true;
    session.transcriptsVisibleToStaff = false;
    openView();
    expect(await screen.findByText("Mia Bennett")).toBeInTheDocument();
    expect(screen.getByText("Flagged for review")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Open transcript" }));
    const answer = mockDb.tutorMessages.find(
      (row) => row.sessionId === session.id && row.role === "tutor",
    )!;
    expect(await screen.findByText(answer.text)).toBeInTheDocument();
    expect(screen.getByText("AI")).toBeInTheDocument();
    expect(screen.getByText("Cited sources")).toBeInTheDocument();
    if (session.consentId) expect(screen.queryByText(session.consentId)).not.toBeInTheDocument();
  });

  it.each([403, 404])(
    "shows the privacy notice on %i and requests only the selected session",
    async (status) => {
      const session = mockDb.tutorSessions.find((row) => row.tenantId === tenant)!;
      session.flaggedForReview = false;
      session.transcriptsVisibleToStaff = false;
      const ids: string[] = [];
      server.events.on("request:start", record);
      function record({ request }: { request: Request }) {
        const url = new URL(request.url);
        if (url.pathname.endsWith("/messages")) ids.push(url.pathname);
      }
      if (status === 404)
        server.use(
          http.get("*/api/v1/tutor-sessions/:id/messages", () =>
            HttpResponse.json(
              {
                error: { code: "not_found", message: "Not found" },
              },
              { status: 404 },
            ),
          ),
        );
      try {
        openView();
        fireEvent.click(await screen.findByRole("button", { name: "Open transcript" }));
        expect(await screen.findByText("This transcript is private")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
        expect(ids).toEqual(["/api/v1/tutor-sessions/" + session.id + "/messages"]);
      } finally {
        server.events.removeListener("request:start", record);
      }
    },
  );
});
