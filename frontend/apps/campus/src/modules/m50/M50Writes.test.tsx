import { APPRAISAL_IDS, mockDb, STAFF_EMPLOYMENT, TENANT } from "@nexus/mocks";
import * as appraisalServices from "@nexus/services";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const ids = APPRAISAL_IDS[tenant];
const route = "/people/appraisal";

function fixtureReview() {
  return mockDb.appraisalReviews.find((row) => row.id === ids.review)!;
}

function reviewInProgress(status: "not_started" | "manager_review") {
  const review = fixtureReview();
  const reviewIndex = mockDb.appraisalReviews.indexOf(review);
  mockDb.appraisalReviews[reviewIndex] = {
    ...review,
    status: "completed",
    overallRating: review.overallRating ?? 3,
    completedAt: review.completedAt ?? review.updatedAt,
    signedOffAt: null,
  };
  const row = {
    ...review,
    id: globalThis.crypto.randomUUID(),
    status,
    managerComments: null,
    overallRating: null,
    completedAt: null,
    signedOffAt: null,
  };
  mockDb.appraisalReviews.push(row);
  return row;
}

async function selectTab(name: string) {
  fireEvent.mouseDown(await screen.findByRole("tab", { name }));
}

async function selectStaff(id: string) {
  const picker = await screen.findByRole("combobox", { name: "Staff member" });
  fireEvent.change(picker, { target: { value: id } });
}

function expectNotice(message: string) {
  const notice = screen.getAllByRole("status").find((item) => item.textContent === message);
  expect(notice).toHaveAttribute("aria-live", "polite");
}

describe("M50 write controls", () => {
  it("lets a teacher add a goal, acknowledge, review and sign off", async () => {
    const review = reviewInProgress("not_started");
    const observationIndex = mockDb.staffObservations.findIndex(
      (row) => row.id === ids.observation,
    );
    const observation = mockDb.staffObservations[observationIndex]!;
    mockDb.staffObservations[observationIndex] = {
      ...observation,
      status: "shared",
      sharedAt: observation.sharedAt ?? observation.updatedAt,
      acknowledgedAt: null,
    };
    const cycleIndex = mockDb.appraisalCycles.findIndex(
      (row) => row.id === review.appraisalCycleId,
    );
    mockDb.appraisalCycles[cycleIndex] = { ...mockDb.appraisalCycles[cycleIndex]!, status: "open" };
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      fireEvent.click(await screen.findByRole("button", { name: "Add goal" }));
      const title = await screen.findByRole("textbox", { name: "Goal title" });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Enter a value.")).toBeVisible();
      expect(
        fetch.mock.calls.some(
          ([request, options]) =>
            (request instanceof Request ? request.method : options?.method) === "POST",
        ),
      ).toBe(false);
      fireEvent.change(title, { target: { value: "Practice classroom check-ins" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Goal added")).toBeVisible();
      expectNotice("Goal added");
      const added = mockDb.staffGoals.find((row) => row.title === "Practice classroom check-ins");
      expect(added).toMatchObject({ staffEmploymentId: STAFF_EMPLOYMENT.rvTom, status: "draft" });

      await selectTab("Observations");
      fireEvent.click(await screen.findByRole("button", { name: "Acknowledge" }));
      expect(await screen.findByText("Observation acknowledged")).toBeVisible();

      await selectTab("Reviews");
      fireEvent.click(await screen.findByRole("button", { name: "Write self review" }));
      const comments = await screen.findByRole("textbox", { name: "Self-review comments" });
      const submit = screen.getByRole("button", { name: "Submit review" });
      fireEvent.change(comments, { target: { value: "a".repeat(4001) } });
      fireEvent.click(submit);
      expect(await screen.findByText("Use at most 4,000 characters.")).toBeVisible();
      expect(mockDb.appraisalReviews.find((row) => row.id === review.id)?.status).toBe(
        "not_started",
      );
      fireEvent.change(comments, { target: { value: "I tested a new feedback routine." } });
      fireEvent.click(submit);
      expect(await screen.findByText("Self review submitted")).toBeVisible();
      expect(comments).not.toBeInTheDocument();

      const signOff = await screen.findByRole("button", { name: "Sign off" });
      fireEvent.click(signOff);
      let dialog = await screen.findByRole("dialog", { name: "Sign off" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(signOff).toHaveFocus(), { timeout: 5000 });
      expect(fixtureReview().status).toBe("completed");
      fireEvent.click(signOff);
      dialog = await screen.findByRole("dialog", { name: "Sign off" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Sign off" }));
      expect(await screen.findByText("Review signed off")).toBeVisible();
      expect(fixtureReview().status).toBe("signed_off");
    } finally {
      fetch.mockRestore();
    }
  });

  it("lets a manager update goals, record and share, review and decide AI suggestions", async () => {
    const review = reviewInProgress("manager_review");
    const goalIndex = mockDb.staffGoals.findIndex(
      (row) => row.staffEmploymentId === review.staffEmploymentId,
    );
    mockDb.staffGoals[goalIndex] = { ...mockDb.staffGoals[goalIndex]!, status: "draft" };
    const goal = mockDb.staffGoals[goalIndex]!;
    const ownEmployment = mockDb.staffEmployments.find(
      (row) => row.staffProfileId === review.reviewerStaffProfileId,
    )!;
    const seedSuggestion = mockDb.appraisalAiSuggestions.find(
      (row) => row.observationId === ids.observation,
    )!;
    const suggestion = {
      ...seedSuggestion,
      id: globalThis.crypto.randomUUID(),
      kind: "pd_suggestion" as const,
      observationId: null,
      appraisalReviewId: review.id,
      decision: "pending" as const,
      decidedAt: null,
      decidedByStaffProfileId: null,
      text: "Try a workshop on assessment feedback.",
    };
    mockDb.appraisalAiSuggestions.push(suggestion);

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    await selectStaff(review.staffEmploymentId);
    const goalItem = within(
      (await screen.findByRole("heading", { name: goal.title })).closest("li")!,
    );
    fireEvent.click(goalItem.getByRole("button", { name: "Agree" }));
    expect(await goalItem.findByText("Agreed")).toBeVisible();
    fireEvent.click(goalItem.getByRole("button", { name: "Drop" }));
    const dropDialog = await screen.findByRole("dialog", { name: "Drop goal" });
    fireEvent.click(within(dropDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(goalItem.getByRole("button", { name: "Drop" })).toHaveFocus(), {
      timeout: 5000,
    });
    fireEvent.click(goalItem.getByRole("button", { name: "Achieved" }));
    expect(await goalItem.findByText("Achieved")).toBeVisible();

    await selectTab("Observations");
    await selectStaff(ownEmployment.id);
    expect(await screen.findByText("No observations yet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Record observation" })).not.toBeInTheDocument();
    await selectStaff(review.staffEmploymentId);
    fireEvent.click(await screen.findByRole("button", { name: "Record observation" }));
    fireEvent.change(await screen.findByLabelText(/Observed at \(device time\)/), {
      target: { value: "2026-10-06T10:30" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Observation focus" }), {
      target: { value: "Feedback during small-group work" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add rating" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Criterion" }), {
      target: { value: "Feedback" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Score" }), { target: { value: "3" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Comments (optional)" }), {
      target: { value: "Learners used feedback in the next activity." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Observation recorded")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Share" }));
    expect(await screen.findByText("Observation shared")).toBeVisible();
    const recorded = mockDb.staffObservations.find(
      (row) => row.focus === "Feedback during small-group work",
    );
    expect(recorded).toMatchObject({
      status: "shared",
      ratings: [{ criterion: "Feedback", score: 3 }],
    });

    await selectTab("Reviews");
    const writeReview = await screen.findByRole("button", { name: "Write manager review" });
    const reviewItem = within(writeReview.closest("li")!);
    fireEvent.click(writeReview);
    fireEvent.change(reviewItem.getByRole("textbox", { name: "Manager comments" }), {
      target: { value: "The feedback supported independent practice." },
    });
    fireEvent.click(reviewItem.getByRole("radio", { name: "4 out of 5" }));
    fireEvent.click(reviewItem.getByRole("button", { name: "Submit review" }));
    expect(await screen.findByText("Manager review submitted")).toBeVisible();
    expectNotice("Manager review submitted");
    expect(await reviewItem.findByText("Overall rating: 4 out of 5")).toBeVisible();

    fireEvent.click(reviewItem.getByRole("button", { name: "View details" }));
    expect(await reviewItem.findByText("AI suggestion — a person decides")).toBeVisible();
    fireEvent.click(reviewItem.getByRole("button", { name: "Accept" }));
    expect(await reviewItem.findByText("Suggestion accepted")).toBeVisible();
    expectNotice("Suggestion accepted");
    expect(reviewItem.getByText("The feedback supported independent practice.")).toBeVisible();
    expect(mockDb.appraisalAiSuggestions.find((row) => row.id === suggestion.id)?.decision).toBe(
      "accepted",
    );
  });

  it("keeps write controls scoped when appraisal management permission is removed", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter(
            (permission) => permission !== "m50.appraisal.manage",
          ),
        };
      }
    }
    const review = reviewInProgress("manager_review");
    const observation = mockDb.staffObservations.find((row) => row.id === ids.observation)!;
    const reviewIndex = mockDb.appraisalReviews.findIndex((row) => row.id === review.id);
    mockDb.appraisalReviews[reviewIndex] = {
      ...review,
      reviewerStaffProfileId: observation.observedStaffProfileId,
    };
    const goal = mockDb.staffGoals.find(
      (row) => row.staffEmploymentId === review.staffEmploymentId,
    )!;
    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    expect(await screen.findByText(goal.title)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Agree|Achieved|Drop)$/ }),
    ).not.toBeInTheDocument();

    await selectTab("Observations");
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    expect(await screen.findByText(observation.comments!)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Record observation|Share|Accept|Reject)$/ }),
    ).not.toBeInTheDocument();
    await selectTab("Reviews");
    expect(await screen.findByText("Manager review")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Write manager review" })).not.toBeInTheDocument();
  });

  it("shows the appraisal setup hint when a teacher has no goals or reviews", async () => {
    for (const rows of [mockDb.staffGoals, mockDb.appraisalReviews]) {
      for (let index = rows.length - 1; index >= 0; index--) {
        if (rows[index]?.staffEmploymentId === STAFF_EMPLOYMENT.rvTom) rows.splice(index, 1);
      }
    }
    renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
    expect(
      await screen.findByText("You can add goals once your appraisal is set up."),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add goal" })).not.toBeInTheDocument();
  });

  it("offers sorted employment choices from a teacher's own goals and reviews", async () => {
    const own = STAFF_EMPLOYMENT.rvTom;
    const extra = globalThis.crypto.randomUUID();
    const review = {
      ...fixtureReview(),
      id: globalThis.crypto.randomUUID(),
      staffEmploymentId: extra,
    };
    const useReviews = appraisalServices.useAppraisalReviews;
    const reads = vi
      .spyOn(appraisalServices, "useAppraisalReviews")
      .mockImplementation((...args) => {
        const query = useReviews(...args);
        if (!query.data) return query;
        return { ...query, data: { ...query.data, items: [...query.data.items, review] } };
      });
    try {
      renderApp(route, { as: persona(tenant, "teacher"), modules: MODULES });
      fireEvent.click(await screen.findByRole("button", { name: "Add goal" }));
      const picker = await screen.findByRole("combobox", { name: "Employment" });
      const choices = within(picker).getAllByRole<HTMLOptionElement>("option");
      expect(choices.map((choice) => choice.value)).toEqual([own, extra].sort());
      expect(picker).toHaveValue(choices[0]?.value);
    } finally {
      reads.mockRestore();
    }
  });

  it("uses the fixed conflict message when a goal changed after the list was loaded", async () => {
    const goalIndex = mockDb.staffGoals.findIndex(
      (row) => row.staffEmploymentId === STAFF_EMPLOYMENT.rvTom,
    );
    mockDb.staffGoals[goalIndex] = { ...mockDb.staffGoals[goalIndex]!, status: "draft" };
    const goal = mockDb.staffGoals[goalIndex]!;
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    await selectStaff(goal.staffEmploymentId);
    const agree = await screen.findByRole("button", { name: "Agree" });
    mockDb.staffGoals[goalIndex] = { ...goal, status: "dropped" };
    fireEvent.click(agree);
    const message = await screen.findByText("This record changed. Refresh and try again");
    expect(message).toHaveAttribute("role", "alert");
    expect(message).not.toHaveTextContent(goal.title);
  });
});
