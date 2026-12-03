import { apiError, ISSUED_CREDENTIAL, mockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ShareToggle } from "./ShareToggle";

function renderToggle(credentialId: string) {
  signInAs(persona(TENANT.riverside, "learner"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ShareToggle credentialId={credentialId} />
    </AppProviders>,
  );
}

describe("ShareToggle", () => {
  it("hides then shows a learner's own credential and announces pressed state", async () => {
    renderToggle(ISSUED_CREDENTIAL.rvOliverExpired);
    const hide = await screen.findByRole("button", { name: "Hide from family" });
    await waitFor(() => expect(hide).toBeEnabled());
    expect(hide).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Hidden from family")).not.toBeInTheDocument();

    fireEvent.click(hide);
    const show = await screen.findByRole("button", { name: "Show to family" });
    expect(show).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Hidden from family")).toBeInTheDocument();
    expect(mockDb.hiddenCredentialIds).toContain(ISSUED_CREDENTIAL.rvOliverExpired);

    fireEvent.click(show);
    const hideAgain = await screen.findByRole("button", { name: "Hide from family" });
    expect(hideAgain).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Hidden from family")).not.toBeInTheDocument();
    expect(mockDb.hiddenCredentialIds).not.toContain(ISSUED_CREDENTIAL.rvOliverExpired);
  });

  it("shows Connect to save offline and sends no request", async () => {
    const sent = vi.fn();
    server.use(
      http.post("*/api/v1/issued-credentials/:id/share", () => {
        sent();
        return apiError(500, "internal");
      }),
    );
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderToggle(ISSUED_CREDENTIAL.rvOliverExpired);
      const button = await screen.findByRole("button", { name: "Hide from family" });
      await waitFor(() => expect(button).toBeEnabled());
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(button).toBeDisabled();
      expect(screen.getByText("Connect to save")).toBeInTheDocument();
      fireEvent.click(button);
      expect(sent).not.toHaveBeenCalled();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows a fixed message on server error without echoing server text", async () => {
    server.use(
      http.post("*/api/v1/issued-credentials/:id/share", () => apiError(403, "forbidden")),
    );
    renderToggle(ISSUED_CREDENTIAL.rvOliverExpired);
    const button = await screen.findByRole("button", { name: "Hide from family" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You are not allowed to make this change.",
    );
    expect(screen.queryByText("You do not have permission for this.")).not.toBeInTheDocument();
  });
});
