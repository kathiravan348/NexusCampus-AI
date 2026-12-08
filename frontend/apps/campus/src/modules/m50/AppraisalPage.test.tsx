import { APPRAISAL_IDS, mockDb, STAFF_EMPLOYMENT, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const ids = APPRAISAL_IDS[tenant];
const route = "/people/appraisal";
const aiLabel = "AI suggestion — a person decides";

describe("AppraisalPage (M50)", () => {
  it("shows only a Riverside teacher's own goals, shared observations, reviews and certifications", async () => {
    const ownGoal = mockDb.staffGoals.find(
      (row) => row.staffEmploymentId === STAFF_EMPLOYMENT.rvTom,
    )!;
    const anotherGoal = mockDb.staffGoals.find(
      (row) => row.tenantId === tenant && row.staffEmploymentId !== ownGoal.staffEmploymentId,
    )!;
    const anotherEmployment = mockDb.staffEmployments.find(
      (row) => row.id === anotherGoal.staffEmploymentId,
    )!;
    const observation = mockDb.staffObservations.find((row) => row.id === ids.observation)!;
    const review = mockDb.appraisalReviews.find((row) => row.id === ids.review)!;
    const certification = mockDb.staffCertifications.find(
      (row) => row.staffProfileId === observation.observedStaffProfileId,
    )!;
    const course = mockDb.pdCourses.find((row) => row.tenantId === tenant)!;
    mockDb.staffObservations.push({
      ...observation,
      id: globalThis.crypto.randomUUID(),
      focus: "Unshared classroom observation",
      status: "draft",
      sharedAt: null,
      acknowledgedAt: null,
    });
    mockDb.appraisalReviews.push({
      ...review,
      id: globalThis.crypto.randomUUID(),
      staffEmploymentId: anotherEmployment.id,
      managerComments: "Another staff member’s private review",
    });
    mockDb.staffCertifications.push({
      ...certification,
      id: globalThis.crypto.randomUUID(),
      staffProfileId: anotherEmployment.staffProfileId,
      name: "Another staff member’s certification",
    });

    const { router } = renderApp(route, {
      as: persona(tenant, "teacher"),
      modules: MODULES,
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Appraisal & development" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    expect(screen.queryByLabelText("Staff member")).not.toBeInTheDocument();
    expect(await screen.findByText(ownGoal.title)).toBeInTheDocument();
    expect(screen.queryByText(anotherGoal.title)).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Observations" }));
    const observations = await screen.findByRole("list", { name: "Observations" });
    expect(within(observations).getAllByRole("listitem")).toHaveLength(1);
    expect(within(observations).getByText(observation.focus)).toBeInTheDocument();
    expect(screen.queryByText("Unshared classroom observation")).not.toBeInTheDocument();
    expect(screen.queryByText(observation.comments!)).not.toBeInTheDocument();
    fireEvent.click(within(observations).getByRole("button", { name: "View details" }));
    expect(await screen.findByText(observation.comments!)).toBeInTheDocument();
    expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    const reviews = await screen.findByRole("list", { name: "Reviews" });
    expect(within(reviews).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(review.managerComments!)).not.toBeInTheDocument();
    fireEvent.click(within(reviews).getByRole("button", { name: "View details" }));
    expect(await screen.findByText(review.managerComments!)).toBeInTheDocument();
    expect(screen.queryByText("Another staff member’s private review")).not.toBeInTheDocument();
    expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Development" }));
    expect(await screen.findByText(course.title)).toBeInTheDocument();
    expect(await screen.findByText(certification.name)).toBeInTheDocument();
    expect(screen.queryByText("Another staff member’s certification")).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain(review.managerComments);
  });

  it("filters by the staff member the Riverside admin selects and labels their AI suggestions", async () => {
    const ownReview = mockDb.appraisalReviews.find((row) => row.id === ids.review)!;
    const observation = mockDb.staffObservations.find((row) => row.id === ids.observation)!;
    const suggestion = mockDb.appraisalAiSuggestions.find(
      (row) => row.observationId === ids.observation,
    )!;
    const pdSuggestion = {
      ...suggestion,
      id: globalThis.crypto.randomUUID(),
      kind: "pd_suggestion" as const,
      observationId: null,
      appraisalReviewId: ownReview.id,
      text: "Consider a workshop on formative assessment.",
    };
    mockDb.appraisalAiSuggestions.push(pdSuggestion);
    const anotherEmployment = mockDb.staffEmployments.find(
      (row) => row.tenantId === tenant && row.id !== ownReview.staffEmploymentId,
    )!;
    mockDb.appraisalReviews.push({
      ...ownReview,
      id: globalThis.crypto.randomUUID(),
      staffEmploymentId: anotherEmployment.id,
      managerComments: "Another staff member’s private review",
    });
    const { router } = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const picker = await screen.findByRole("combobox", { name: "Staff member" });
    expect(within(picker).getByRole("option", { selected: true })).toHaveTextContent(
      "Pick a staff member",
    );
    expect(screen.queryByRole("list", { name: "Goals" })).not.toBeInTheDocument();
    fireEvent.change(picker, { target: { value: STAFF_EMPLOYMENT.rvTom } });

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    const reviews = await screen.findByRole("list", { name: "Reviews" });
    expect(within(reviews).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(ownReview.selfComments!)).not.toBeInTheDocument();
    expect(screen.queryByText(ownReview.managerComments!)).not.toBeInTheDocument();
    fireEvent.click(within(reviews).getByRole("button", { name: "View details" }));
    expect(await screen.findByText(ownReview.selfComments!)).toBeInTheDocument();
    expect(await screen.findByText(ownReview.managerComments!)).toBeInTheDocument();
    expect(screen.queryByText("Another staff member’s private review")).not.toBeInTheDocument();
    expect(await screen.findByText(pdSuggestion.text)).toBeInTheDocument();
    expect(screen.getByText(aiLabel)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Observations" }));
    expect(await screen.findByText(observation.focus)).toBeInTheDocument();
    expect(screen.queryByText(suggestion.text)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View details" }));
    expect(await screen.findByText(aiLabel)).toBeInTheDocument();
    expect(screen.getByText(suggestion.text)).toBeInTheDocument();
    expect(screen.getByText(suggestion.reasons[0]!)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain(suggestion.text);
  });

  it("lets a manager without directory access pick staff from appraisal records", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter((permission) => permission !== "m47.staff.read"),
        };
      }
    }
    const goal = mockDb.staffGoals.find((row) => row.staffEmploymentId === STAFF_EMPLOYMENT.rvTom)!;
    const anotherGoal = mockDb.staffGoals.find(
      (row) => row.tenantId === tenant && row.staffEmploymentId !== goal.staffEmploymentId,
    )!;

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    const picker = await screen.findByRole("combobox", { name: "Staff member" });
    const choices = await within(picker).findAllByRole<HTMLOptionElement>("option", {
      name: /^Staff \d+$/,
    });
    expect(choices.filter((choice) => choice.value === goal.staffEmploymentId)).toHaveLength(1);
    expect(choices.some((choice) => choice.value === anotherGoal.staffEmploymentId)).toBe(true);
    expect(picker).toHaveValue("");
    expect(screen.getByText("Pick a staff member", { selector: ":not(option)" })).toBeVisible();
    expect(screen.queryByRole("list", { name: "Goals" })).not.toBeInTheDocument();

    fireEvent.change(picker, { target: { value: goal.staffEmploymentId } });
    expect(await screen.findByText(goal.title)).toBeInTheDocument();
    expect(screen.queryByText(anotherGoal.title)).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Reviews" }));
    expect(await screen.findByRole("list", { name: "Reviews" })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Observations" }));
    expect(
      await screen.findByText("Staff directory access is required to see observations."),
    ).toBeVisible();
    expect(screen.queryByRole("list", { name: "Observations" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Development" }));
    expect(
      await screen.findByText("Staff directory access is required to see certifications."),
    ).toBeVisible();
    expect(
      await screen.findByRole("heading", { name: "Professional development courses" }),
    ).toBeVisible();
    expect(screen.queryByRole("list", { name: "Certifications" })).not.toBeInTheDocument();

    fireEvent.change(picker, { target: { value: "" } });
    expect(screen.getByText("Pick a staff member", { selector: ":not(option)" })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Professional development courses" }),
    ).not.toBeInTheDocument();
  });

  it.each(["guardian", "learner"] as const)(
    "hides the menu entry and blocks the appraisal route for a Riverside %s",
    async (role) => {
      const user = persona(tenant, role);
      const home = renderApp("/", { as: user, modules: MODULES });
      const nav = await screen.findByRole("navigation", { name: "Main navigation" });
      expect(
        within(nav).queryByRole("link", { name: "Appraisal & development" }),
      ).not.toBeInTheDocument();
      home.unmount();

      renderApp(route, { as: user, modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    },
  );

  it("keeps certifications visible when the teacher lacks catalogue permission", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter((permission) => permission !== "m50.pd.read"),
        };
      }
    }

    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Development" }));
    expect(await screen.findByRole("list", { name: "Certifications" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Professional development courses" }),
    ).not.toBeInTheDocument();
  });
});
