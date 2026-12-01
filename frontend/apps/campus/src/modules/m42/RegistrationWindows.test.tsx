import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RegistrationWindows } from "./RegistrationWindows";

describe("RegistrationWindows", () => {
  it("shows a closed window's decided requests with who decided", async () => {
    signInAs(persona(TENANT.northbridge, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <RegistrationWindows />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Registration windows" });
    expect(within(list).getByText("Draft")).toBeInTheDocument();
    expect(within(list).getAllByText("6–18 credits per learner")).toHaveLength(2);
    const closed = within(list).getByText("Closed").closest("li")!;
    fireEvent.click(within(closed).getByRole("button", { name: "View requests" }));
    const requests = await screen.findByRole("list", { name: "Elective requests" });
    expect(within(requests).getByText("Confirmed")).toBeInTheDocument();
    expect(within(requests).getByText("Not accepted")).toBeInTheDocument();
    expect(within(requests).getAllByText(/^Decided by .+, /)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Back to windows" }));
    expect(await screen.findByRole("list", { name: "Registration windows" })).toBeInTheDocument();
  });
});
