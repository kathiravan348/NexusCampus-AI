import { LEARNER, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { DiaryDayList, type PendingDiaryEntry } from "./DiaryDayList";

function renderList(learnerId: string, date: string, pending: readonly PendingDiaryEntry[] = []) {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DiaryDayList learnerId={learnerId} date={date} pending={pending} />
    </AppProviders>,
  );
}

describe("DiaryDayList", () => {
  it("lists a child's day newest first with details and sharing labels", async () => {
    const meal = mockDb.diaryEntries.find(
      (e) => e.learnerId === LEARNER.lsKavya && e.kind === "meal",
    )!;
    const toilet = mockDb.diaryEntries.find(
      (e) => e.learnerId === LEARNER.lsKavya && e.kind === "toilet",
    )!;
    toilet.sharedWithFamily = false;
    renderList(LEARNER.lsKavya, meal.date);
    const list = await screen.findByRole("list", { name: "Diary entries" });
    const kinds = [...list.querySelectorAll("li p.font-semibold")].map((p) => p.textContent);
    expect(kinds).toEqual(["Note", "Nap", "Toilet", "Meal"]);
    expect(screen.getByText("Amount: Most")).toBeInTheDocument();
    expect(screen.getByText(/^Until /)).toBeInTheDocument();
    expect(screen.getByText("Chose a picture book.")).toBeInTheDocument();
    expect(screen.getByText("Staff only")).toBeInTheDocument();
    expect(screen.getAllByText("Shared with family")).toHaveLength(3);
  });

  it("marks outbox entries for this child and day as waiting to send", async () => {
    const date = "2026-09-14";
    const input = {
      clientId: "6c1f8c1e-2f7a-4c55-9d0e-0b7f2c9a1e11",
      deviceId: null,
      learnerId: LEARNER.lsRohan,
      kind: "nappy" as const,
      occurredAt: date + "T09:30:00Z",
      amount: null,
      napEndedAt: null,
      nappyState: "dry" as const,
      note: null,
      sharedWithFamily: true,
    };
    const other = { ...input, clientId: "6c1f8c1e-2f7a-4c55-9d0e-0b7f2c9a1e12" };
    renderList(LEARNER.lsRohan, date, [
      { entryId: "obx-1", input },
      { entryId: "obx-2", input: { ...other, learnerId: LEARNER.lsKavya } },
    ]);
    expect(await screen.findByText("Waiting to send")).toBeInTheDocument();
    expect(screen.getByText("Nappy: Dry")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("matches a waiting entry to the day in the institution's time zone (NEX-279)", async () => {
    const input = {
      clientId: "6c1f8c1e-2f7a-4c55-9d0e-0b7f2c9a1e13",
      deviceId: null,
      learnerId: LEARNER.lsRohan,
      kind: "toilet" as const,
      // 01:30 on 14 Sep in Little Steps (Asia/Kolkata), still 13 Sep in UTC.
      occurredAt: "2026-09-13T20:00:00Z",
      amount: null,
      napEndedAt: null,
      nappyState: null,
      note: null,
      sharedWithFamily: false,
    };
    const local = renderList(LEARNER.lsRohan, "2026-09-14", [{ entryId: "obx-3", input }]);
    expect(await screen.findByText("Waiting to send")).toBeInTheDocument();
    local.unmount();
    renderList(LEARNER.lsRohan, "2026-09-13", [{ entryId: "obx-3", input }]);
    expect(await screen.findByText("No entries for this day.")).toBeInTheDocument();
    expect(screen.queryByText("Waiting to send")).not.toBeInTheDocument();
  });

  it("shows the empty state for a day without entries", async () => {
    renderList(LEARNER.lsAnaya, "2026-01-05");
    expect(await screen.findByText("No entries for this day.")).toBeInTheDocument();
  });
});
