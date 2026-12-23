import { ComparisonSuggestionSchema } from "@nexus/contracts";
import { GROUP, INSTITUTION, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const show = () =>
  renderApp("/operations/group", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
const only = (...codes: string[]) => {
  mockDb.roles = mockDb.roles.map((role) => ({
    ...role,
    permissions: [...role.permissions.filter((code) => !code.startsWith("m73.")), ...codes],
  }));
};
const itemCard = async (name: string) => {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Shared catalogue" }, T));
  const rows = await screen.findByRole("list", { name: "Shared catalogue" }, T);
  return within(within(rows).getByRole("heading", { name }).closest("li")!);
};
const confirm = async (title: string, label: string) => {
  const dialog = within(await screen.findByRole("dialog", { name: title }, T));
  fireEvent.click(dialog.getByRole("button", { name: label }));
};
function addComparison() {
  mockDb.comparisonSuggestions = [
    ComparisonSuggestionSchema.parse({
      id: "comparison-test",
      tenantId: TENANT.riverside,
      groupId: GROUP.riverside,
      kpiCodes: ["enrolment"],
      institutionIds: [INSTITUTION.riversideSchool, "institution-other"],
      periodFrom: "2026-10-01",
      periodTo: "2026-10-31",
      summary: "Enrolment differs between the two institutions.",
      reasons: ["Built from the group's totals only."],
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
      createdAt: "2026-11-02T09:00:00Z",
    }),
  ];
}

afterEach(() => {
  resetMockDb();
});

describe("Group console actions (M73)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M73")?.load();
  }, 20_000);

  it("publishes a draft only after a confirmation", async () => {
    show();
    const name = "Shared mathematics curriculum";
    const card = await itemCard(name);
    const status = () => mockDb.groupCatalogueItems.find((row) => row.name === name)?.status;
    fireEvent.click(card.getByRole("button", { name: "Publish" }));
    const dialog = within(await screen.findByRole("dialog", { name: `Publish ${name}?` }, T));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(status()).toBe("draft");
    fireEvent.click(card.getByRole("button", { name: "Publish" }));
    await confirm(`Publish ${name}?`, "Publish");
    expect(await card.findByText("Published.", {}, T)).toBeVisible();
    expect(status()).toBe("published");
    expect(await card.findByRole("button", { name: "Retire" }, T)).toBeVisible();
  });

  it("lets an institution use an item and does not offer it twice", async () => {
    show();
    const name = "Science practice resources";
    const card = await itemCard(name);
    fireEvent.click(card.getByRole("button", { name: "Let an institution use it" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: `Who should use ${name}?` }, T),
    );
    fireEvent.change(dialog.getByRole("combobox", { name: "When the group changes it" }), {
      target: { value: "copy" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Let an institution use it" }));
    expect(await card.findByText(/keeps its own copy of version 1/, {}, T)).toBeVisible();
    await waitFor(
      () =>
        expect(
          card.queryByRole("button", { name: "Let an institution use it" }),
        ).not.toBeInTheDocument(),
      T,
    );
  });

  it("says in plain words when somebody else was faster", async () => {
    server.use(
      http.post("*/api/v1/group-catalogue-items/:id/status", () =>
        HttpResponse.json(
          { error: { code: "conflict", message: "raw server text" } },
          { status: 409 },
        ),
      ),
    );
    show();
    const card = await itemCard("Science practice resources");
    fireEvent.click(card.getByRole("button", { name: "Retire" }));
    await confirm("Retire Science practice resources?", "Retire");
    expect(await card.findByRole("alert", {}, T)).toHaveTextContent(
      "This was changed in the meantime. Check it and try again.",
    );
    expect(document.body).not.toHaveTextContent("raw server text");
  });

  it("saves the answer to an AI comparison once", async () => {
    addComparison();
    show();
    const rows = within(await screen.findByRole("list", { name: "AI comparisons" }, T));
    expect(rows.getByText("Your answer changes no figure and no setting.")).toBeVisible();
    fireEvent.click(rows.getByRole("button", { name: "Dismiss" }));
    expect(await rows.findByText("Your answer is saved.", {}, T)).toBeVisible();
    expect(await rows.findByText("Dismissed", {}, T)).toBeVisible();
    expect(rows.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows no action to someone who may only read", async () => {
    addComparison();
    only("m73.group.read");
    show();
    const rows = within(await screen.findByRole("list", { name: "AI comparisons" }, T));
    expect(rows.queryByRole("button")).not.toBeInTheDocument();
    const card = await itemCard("Science practice resources");
    expect(card.queryByRole("button")).not.toBeInTheDocument();
  });
});
