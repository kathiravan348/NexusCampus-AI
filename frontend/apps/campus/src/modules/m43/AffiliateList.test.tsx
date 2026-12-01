import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { AffiliateList } from "./AffiliateList";

describe("AffiliateList", () => {
  it("shows a paused affiliate with a masked payout e-mail", async () => {
    signInAs(persona(TENANT.harmony, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <AffiliateList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Affiliates" });
    const guild = within(list).getByText("East Coast Guild").closest("li")!;
    expect(within(guild).getByText("Paused")).toBeInTheDocument();
    expect(
      within(guild).getByText("MUSIC-REF-01 · 15% commission · payouts to g•••@music.test"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/guild@music\.test/)).not.toBeInTheDocument();
  });
});
