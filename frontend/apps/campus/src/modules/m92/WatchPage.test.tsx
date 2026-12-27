import { mockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const TOM = "rp-rv-tom-staff";
const closed = vi.fn();

/** A browser that can receive a picture. */
class Peer extends EventTarget {
  iceGatheringState = "complete";
  connectionState = "new";
  localDescription: { sdp: string } | null = null;
  addTransceiver = vi.fn();
  close = closed;
  createOffer = () => Promise.resolve({ sdp: "v=0" });
  setLocalDescription = (value: { sdp: string }) => {
    this.localDescription = value;
    return Promise.resolve();
  };
  setRemoteDescription = vi.fn(() => Promise.resolve());
}

/** The teacher was chosen for two cameras of the north campus, at any hour. */
function choose(patch: object = {}) {
  mockDb.cameraViewers = mockDb.cameraViewers.map((row) =>
    row.staffProfileId === TOM
      ? {
          ...row,
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          startTime: "00:00",
          endTime: "23:59",
          from: "2026-01-01",
          to: "2026-12-31",
          endedAt: null,
          ...patch,
        }
      : row,
  );
}
const teacher = (path: string) =>
  renderApp(path, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const answers = (body: object) =>
  server.use(http.post("*/camera-viewings/:id/connect", () => HttpResponse.json(body)));

beforeEach(() => {
  // Noon in London on a day inside the choice; only the date is fixed.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T12:00:00Z") });
  vi.stubGlobal("RTCPeerConnection", Peer);
  closed.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WatchPage", () => {
  it("shows a picture, logs it, and closes it again", async () => {
    choose();
    answers({ answer: "v=0", problem: null });
    teacher("/watch-cameras");
    await press("Watch Main gate");
    const picture = await screen.findByLabelText("Live picture of Main gate");
    expect(picture).not.toHaveAttribute("controls");
    expect(screen.getByText("The picture is on its way.")).toBeVisible();
    fireEvent.playing(picture);
    expect(await screen.findByText("Live")).toBeVisible();
    const open = () => mockDb.cameraViewings.filter((row) => row.endedAt === null);
    await waitFor(() => expect(open()).toHaveLength(1));
    await press("Stop watching");
    await waitFor(() => expect(open()).toHaveLength(0));
    expect(mockDb.cameraViewings.at(-1)).toMatchObject({
      staffProfileId: TOM,
      cameraId: "cam-rv-gate",
      endReason: "closed",
    });
    expect(closed).toHaveBeenCalled();
    expect(screen.queryByLabelText("Live picture of Main gate")).not.toBeInTheDocument();
  });

  it("says why there is no picture", async () => {
    choose();
    answers({ answer: null, problem: "not_set_up" });
    teacher("/watch-cameras");
    await press("Watch Main gate");
    expect(await screen.findByRole("alert")).toHaveTextContent(/not set up for live pictures yet/);
    mockDb.cameraViewers = mockDb.cameraViewers.map((row) => ({ ...row, endedAt: row.createdAt }));
    await press("Try again");
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("You may not watch this camera now."),
    );
  });

  it("offers nothing outside the hours, without a choice or without a video server", async () => {
    choose({ endTime: "00:01" });
    const first = teacher("/watch-cameras");
    expect(await screen.findByText("Not at this time")).toBeVisible();
    expect(screen.getByText("Main gate")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Watch / })).not.toBeInTheDocument();
    first.unmount();
    mockDb.cameraViewers = [];
    const second = teacher("/watch-cameras");
    expect(await screen.findByText("You were not chosen to watch a camera")).toBeVisible();
    second.unmount();
    renderApp("/watch-cameras", { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Watch cameras" })).not.toBeInTheDocument(),
    );
  });

  it("leads there from the home page only when somebody was chosen", async () => {
    choose();
    const first = teacher("/");
    const link = await screen.findByRole("link", { name: /Watch cameras/ });
    expect(link).toHaveAttribute("href", "/watch-cameras");
    first.unmount();
    mockDb.cameraViewers = [];
    teacher("/");
    await screen.findByRole("region", { name: "Cameras are in use" });
    expect(screen.queryByRole("link", { name: /Watch cameras/ })).not.toBeInTheDocument();
  });
});

describe("Who watched", () => {
  it("shows the log to the administrator", async () => {
    renderApp("/cameras", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Who watched" }));
    const list = within(await screen.findByRole("list", { name: "Who watched" }));
    expect(list.getAllByRole("heading", { name: "Thomas Walsh" })).toHaveLength(3);
    expect(list.getByText("No picture was shown")).toBeVisible();
    expect(list.getByText(/The chosen hours were over/)).toBeVisible();
  });
});
