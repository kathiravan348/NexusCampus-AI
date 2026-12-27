import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const open = (path = "/cameras?part=incidents", role = "admin") =>
  renderApp(path, { as: persona(TENANT.riverside, role), modules: MODULES });
const card = async () => {
  const list = await screen.findByRole("list", { name: "Incidents" });
  return within(within(list).getAllByRole("listitem")[0]!);
};

describe("Incidents", () => {
  it("gives the moment on the clock of the recorder, with seconds", async () => {
    mockDb.cameraProblems = [];
    open();
    const box = await card();
    expect(box.getByRole("heading", { name: "Visitor refused at the gate" })).toBeVisible();
    expect(box.getByText(/^Happened at 16 Dec 2026, 0?7:00:00/)).toBeVisible();
    // The recorder is 4 minutes ahead.
    expect(box.getByText(/^On the recorder, look at 16 Dec 2026, 0?7:04:00/)).toBeVisible();
    expect(box.getByText("Its clock is 4 min 0 s ahead; that is counted in.")).toBeVisible();
    expect(document.body.textContent).not.toContain("Alex Morgan");
  });

  it("does not claim a time when the clock moved since, or is not known", async () => {
    open();
    const box = await card();
    expect(box.getByText(/look well before and after 16 Dec 2026, 0?7:00:00/)).toBeVisible();
    expect(box.getByText(/^Its clock was wrong or was corrected since then/)).toBeVisible();
    expect(box.queryByText(/that is counted in/)).not.toBeInTheDocument();
  });

  it("says what was wrong with the camera at that moment", async () => {
    mockDb.cameraProblems = mockDb.cameraProblems.map((row) => ({
      ...row,
      cameraId: "cam-rv-gate",
      recorderId: "crc-rv-north",
      kind: "offline" as const,
      startedAt: "2026-12-16T06:00:00Z",
    }));
    open();
    expect((await card()).getByText("At that moment: Camera is offline")).toBeVisible();
  });

  it("saves whether the moment was found", async () => {
    open();
    fireEvent.click((await card()).getByRole("button", { name: "Found on Main gate" }));
    expect(await screen.findByText("Your check was saved.")).toBeVisible();
    expect(await screen.findByText(/^Found by Helen Carter,/)).toBeVisible();
  });

  it("is reached from the refused pass", async () => {
    open("/campus/visitors");
    const link = await screen.findByRole("link", { name: "Find on the recorder" });
    expect(link).toHaveAttribute("href", "/cameras?part=incidents");
  });

  it("offers a teacher no way there", async () => {
    open("/campus/visitors", "teacher");
    expect(await screen.findByText("Alex Morgan")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Find on the recorder" })).not.toBeInTheDocument();
  });
});
