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
    expect(screen.getAllByText("Address and sign-in are missing")).toHaveLength(3);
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
    expect(await screen.findByText("Address and sign-in are saved")).toBeVisible();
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
    fireEvent.click(within(list).getByRole("button", { name: "Change camera" }));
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
