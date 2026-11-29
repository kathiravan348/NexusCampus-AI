import { mockDb, TENANT, USER, roleId } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { TutorSettingsForm } from "./TutorSettingsForm";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "@nexus/mocks/node";

const tenant = TENANT.riverside;
function openView() {
  const path = mockDb.learningPaths.find((row) => row.tenantId === tenant)!;
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });
  mockDb.roles
    .find((role) => role.id === roleId(tenant, "teacher"))!
    .permissions.push("m35.tutor.manage");
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TutorSettingsForm spaceId={path.courseSpaceId} />
    </AppProviders>,
  );
  return path;
}

describe("TutorSettingsForm", () => {
  it("saves a changed daily limit and offers only published content", async () => {
    const path = openView();
    const limit = await screen.findByRole("spinbutton", { name: "Daily message limit" });
    const enabled = screen.getByRole("checkbox", { name: "Enable the AI tutor" });
    if ((enabled as HTMLInputElement).checked) fireEvent.click(enabled);
    fireEvent.change(limit, { target: { value: "43" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Tutor settings saved.")).toBeInTheDocument();
    expect(
      mockDb.tutorSettings.find((s) => s.courseSpaceId === path.courseSpaceId)?.dailyMessageLimit,
    ).toBe(43);
    for (const row of mockDb.contentItems.filter(
      (item) => item.tenantId === tenant && item.status !== "published",
    ))
      expect(screen.queryByRole("checkbox", { name: row.title })).not.toBeInTheDocument();
  });

  it("disables saving offline and explains a tenant AI conflict after reconnecting", async () => {
    mockDb.aiSettings.find((s) => s.tenantId === tenant)!.enabled = false;
    openView();
    const button = await screen.findByRole("button", { name: "Save" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(button).toBeDisabled();
      expect(screen.getByText("Saving settings needs a connection")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
    const enabled = screen.getByRole("checkbox", { name: "Enable the AI tutor" });
    if (!(enabled as HTMLInputElement).checked) fireEvent.click(enabled);
    fireEvent.click(button);
    expect(await screen.findByText("AI is switched off for your institution")).toBeInTheDocument();
  });

  it("associates a nested 422 source error with the published sources field", async () => {
    server.use(
      http.put("*/api/v1/course-spaces/:id/tutor", () =>
        HttpResponse.json(
          {
            error: {
              code: "invalid_request",
              message: "Invalid input",
              details: [{ path: "sourceContentIds.0", message: "Invalid source" }],
            },
          },
          { status: 422 },
        ),
      ),
    );
    openView();
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByText("Check this field and try again.")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Published sources" })).toHaveAccessibleDescription(
      "Check this field and try again.",
    );
  });
});
