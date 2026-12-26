import type { MyNumbers as Own } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MyNumbers } from "./MyNumbers";

const state = vi.hoisted(() => ({ data: undefined as Own | undefined, save: vi.fn() }));
vi.mock("@nexus/services", async (original) => ({
  ...(await original<object>()),
  useMyNumbers: () => ({ data: state.data, isError: false }),
  useSaveMyNumbers: () => ({ mutateAsync: state.save }),
}));
vi.mock("./RouteGuard", () => ({ useOnline: () => true }));
vi.mock("./PageLink", () => ({ PageLink: ({ children }: { children: string }) => children }));
vi.mock("./TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "Asia/Kolkata" }),
}));

const CODES = ["enquiriesOpen", "offersOpen", "learnersEnrolled", "learnersNew", "registersOpen"];
const MORE = ["papersSoon", "loansOut", "loansOverdue", "holdsReady"];
const choices = [...CODES, ...MORE].map((code) => ({ code, moduleId: "M12" })) as Own["choices"];
const rest = { moduleId: "M12", unit: "count", currency: null, on: null, missing: 0 } as const;
const empty: Own = {
  codes: [],
  weekly: false,
  choices,
  figures: [],
  week: null,
  generatedAt: "2026-12-28T08:00:00Z",
};
const show = (data: Own) => {
  state.data = data;
  return render(
    <I18nProvider locale="en">
      <MemoryRouter>
        <MyNumbers />
      </MemoryRouter>
    </I18nProvider>,
  );
};

describe("MyNumbers", () => {
  beforeEach(() => state.save.mockReset().mockResolvedValue(empty));

  it("shows nothing to people without a choice", () => {
    expect(show({ ...empty, choices: [] }).container).toBeEmptyDOMElement();
  });

  it("tells the week in plain words", () => {
    const line = (code: string, value: number, previous: number | null) =>
      ({ ...rest, code, value, previous, href: "/admissions" }) as Own["figures"][number];
    const figures = [
      line("enquiriesOpen", 12, 9),
      line("offersOpen", 3, 5),
      line("learnersNew", 4, 4),
      line("learnersEnrolled", 1200, null),
    ];
    show({
      ...empty,
      codes: ["enquiriesOpen"],
      weekly: true,
      week: { startsOn: "2026-12-28", figures },
    });
    const week = within(screen.getByRole("region", { name: "Your week" }));
    expect(week.getByText("12, up from 9 a week before")).toBeVisible();
    expect(week.getByText("3, down from 5 a week before")).toBeVisible();
    expect(week.getByText("4, the same as a week before")).toBeVisible();
    expect(week.getByText("1,200")).toBeVisible();
  });

  it("saves up to eight numbers and offers the summary only with a number", async () => {
    show(empty);
    fireEvent.click(screen.getByRole("button", { name: "Choose my numbers" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("switch", { name: "Weekly summary" })).toBeDisabled();
    const boxes = dialog.getAllByRole("checkbox");
    for (const box of boxes.slice(0, 8)) fireEvent.click(box);
    expect(dialog.getByText("8 of 8 chosen")).toBeVisible();
    expect(boxes[8]).toBeDisabled();
    fireEvent.click(dialog.getByRole("switch", { name: "Weekly summary" }));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    const codes = choices.slice(0, 8).map(({ code }) => code);
    expect(state.save).toHaveBeenCalledWith({ codes, weekly: true });
    expect(await screen.findByText("Your numbers were saved.")).toBeVisible();
  });
});
