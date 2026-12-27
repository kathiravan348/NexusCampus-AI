import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const open = (role = "admin") =>
  renderApp("/cameras", { as: persona(TENANT.riverside, role), modules: MODULES });
const fill = (box: ReturnType<typeof within>, label: RegExp, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });

describe("CamerasPage", () => {
  it("shows cameras under their recorder, with their place", async () => {
    open();
    const list = await screen.findByRole("list", { name: "Cameras of North building recorder" });
    expect(within(list).getByRole("heading", { name: "Main gate" })).toBeVisible();
    expect(within(list).getByText("North Room 101")).toBeVisible();
    expect(within(list).getByText("Switched off")).toBeVisible();
    expect(screen.getAllByText("Address and sign-in are missing")).toHaveLength(1);
  });

  it("shows how recorders are, what they do not tell, and problems now and earlier", async () => {
    open();
    const now = await screen.findByRole("list", { name: "Problems now" });
    expect(within(now).getAllByRole("listitem")).toHaveLength(3);
    expect(within(now).getByText("Recorder does not answer")).toBeVisible();
    expect(within(now).getByText("Ground floor corridor · North building recorder")).toBeVisible();
    expect(screen.getByText("Its clock is 4 min ahead")).toBeVisible();
    expect(screen.getByText(/^It does not answer. Last check:/)).toBeVisible();
    expect(screen.getByText("Nothing recorded for a day")).toBeInTheDocument();
    // An unknown is never shown as fine: a silent recorder claims nothing about its cameras.
    expect(screen.queryByText(/This recorder does not report/)).not.toBeInTheDocument();
  });

  it("names what a recorder does not report", async () => {
    mockDb.cameraRecorders = mockDb.cameraRecorders.map((row) => ({ ...row, reports: ["clock"] }));
    open();
    expect(
      await screen.findByText(
        "This recorder does not report: cameras that are offline, covered cameras, gaps in recording",
      ),
    ).toBeVisible();
  });

  it("adds a recorder with an address on the school network only", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Add a recorder" }));
    const box = within(await screen.findByRole("dialog"));
    const save = box.getByRole("button", { name: "Add a recorder" });
    fill(box, /^Name/, "Gate recorder");
    fill(box, /^Campus/, "cmp-rv-north");
    fill(box, /^Address/, "8.8.8.8");
    fill(box, /^User name/, "viewer");
    fill(box, /^Password/, "demo-only");
    expect(box.getByLabelText(/^Password/)).toHaveAttribute("type", "password");
    expect(save).toBeDisabled();
    fill(box, /^Address/, "192.168.10.20");
    fireEvent.click(save);
    expect(await screen.findByText("The recorder was added.")).toBeVisible();
    expect(await screen.findByText(/^Not checked yet/)).toBeVisible();
    expect(document.body.textContent).not.toContain("192.168.10.20");
  });

  it("adds a classroom camera only after the check of the picture", async () => {
    open();
    fireEvent.click((await screen.findAllByRole("button", { name: "Add a camera" }))[0]!);
    const box = within(await screen.findByRole("dialog"));
    const save = box.getByRole("button", { name: "Add a camera" });
    const place = box.getByLabelText(/^Place/);
    expect(within(place).getAllByRole("option")).toHaveLength(6);
    expect(place.textContent).not.toMatch(/toilet|sick|counselling|changing/i);
    fill(box, /^Name/, "Lab camera");
    fill(box, /^Channel/, "7");
    fill(box, /^Place/, "classroom");
    fill(box, /^Room/, "rom-rv-n2");
    expect(save).toBeDisabled();
    fireEvent.click(box.getByRole("checkbox"));
    fireEvent.click(save);
    expect(await screen.findByText("The camera was added.")).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Lab camera" })).toBeVisible();
    expect(mockDb.cameras.at(-1)).toMatchObject({ channel: 7, placeId: "rom-rv-n2" });
  });

  it("switches a camera off without offering another place", async () => {
    open();
    const list = await screen.findByRole("list", { name: "Cameras of South building recorder" });
    fireEvent.click(within(list).getAllByRole("button", { name: "Change camera" })[0]!);
    const box = within(await screen.findByRole("dialog"));
    expect(box.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(box.getByRole("switch"));
    fireEvent.click(box.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The change was saved.")).toBeVisible();
    expect(await within(list).findByText("Switched off")).toBeVisible();
  });

  it("is closed to a teacher", async () => {
    open("teacher");
    expect(await screen.findByRole("heading", { name: "No access" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Recorders" })).not.toBeInTheDocument();
  });
});
