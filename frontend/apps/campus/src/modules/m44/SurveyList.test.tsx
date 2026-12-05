import type { Survey } from "@nexus/contracts";
import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SurveyList } from "./SurveyList";

function mount(onOpen: (survey: Survey) => void) {
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SurveyList onOpen={onOpen} />
    </AppProviders>,
  );
}

describe("SurveyList", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks a teacher's already-answered staff survey as Answered and shows Open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    signInAs(persona(TENANT.riverside, "teacher"));
    const onOpen = vi.fn();
    mount(onOpen);
    const list = await screen.findByRole("list", { name: "Surveys" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const autumn = within(list).getByText("Autumn Term Staff Workload Pulse").closest("li")!;
    expect(within(autumn).getByText("Answered")).toBeInTheDocument();
    expect(within(autumn).getByText("For staff")).toBeInTheDocument();
    expect(within(autumn).getByText(/^Open .+ to .+/)).toBeInTheDocument();
    fireEvent.click(within(autumn).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: "staff" }));
  });

  it("offers Answer only when an open survey is in its window, unanswered and matches the viewer's profile", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-10T10:00:00Z"));
    signInAs(persona(TENANT.riverside, "admin"));
    const onOpen = vi.fn();
    mount(onOpen);
    const list = await screen.findByRole("list", { name: "Surveys" });
    const staffPulse = within(list).getByText("Autumn Term Staff Workload Pulse").closest("li")!;
    expect(within(staffPulse).queryByText("Answered")).not.toBeInTheDocument();
    fireEvent.click(within(staffPulse).getByRole("button", { name: "Answer" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: "staff" }));

    const archived = within(list).getByText("Parent Consultation Slot Preference").closest("li")!;
    expect(within(archived).getByRole("button", { name: "Open" })).toBeInTheDocument();
  });
});
