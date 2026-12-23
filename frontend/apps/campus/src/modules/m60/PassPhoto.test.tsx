import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const nb = TENANT.northbridge;

/** The smallest PNG the metadata stripper accepts: signature, an empty IHDR, IDAT and IEND. */
function png(name = "gate.png", type = "image/png") {
  const chunk = (tag: string, size = 0) => [
    ...[0, 0, 0, size],
    ...new TextEncoder().encode(tag),
    ...new Array<number>(size + 4).fill(0),
  ];
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const bytes = [...signature, ...chunk("IHDR", 13), ...chunk("IDAT"), ...chunk("IEND")];
  return new File([new Uint8Array(bytes)], name, { type });
}

function onSitePass() {
  const row = mockDb.visitorPasses.find((p) => p.tenantId === nb)!;
  const pass = {
    ...row,
    status: "checked_in" as const,
    checkedInAt: row.createdAt,
    checkedOutAt: null,
    deniedReason: null,
    badgeNumber: "NB-7",
    visitorPhone: "+919800001234",
  };
  mockDb.visitorPasses[mockDb.visitorPasses.indexOf(row)] = pass;
  return pass;
}

async function openCard(name: string, as = persona(nb, "admin"), db = freshDb()) {
  renderApp("/campus/visitors", { as, modules: MODULES, db });
  const list = await screen.findByRole("list", { name: "Visitors" }, T);
  return () => within(list).getAllByRole("heading", { name })[0]!.closest("li")!;
}

describe("M60 visitor photo and badge", () => {
  it("adds a photo, shows it, prints it on the badge and removes it", async () => {
    const db = freshDb();
    const pass = onSitePass();
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    try {
      const card = await openCard(pass.visitorName, persona(nb, "admin"), db);
      const photo = () => within(card()).getByRole("button", { name: "Photo" });
      fireEvent.click(photo());
      let dialog = await screen.findByRole("dialog", { name: "Visitor photo" }, T);
      expect(within(dialog).queryByRole("button", { name: "Remove photo" })).toBeNull();

      const field = () => within(dialog).getByLabelText(/Take or choose/);
      const pdf = new File(["x"], "id.pdf", { type: "application/pdf" });
      fireEvent.change(field(), { target: { files: [pdf] } });
      expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a JPEG or PNG photo.");
      fireEvent.change(field(), { target: { files: [png()] } });
      expect(await screen.findByText("Photo saved", {}, T)).toBeVisible();

      await waitFor(() => expect(photo()).toBeEnabled(), T);
      fireEvent.click(photo());
      dialog = await screen.findByRole("dialog", { name: "Visitor photo" }, T);
      const alt = `Photo of ${pass.visitorName}`;
      const image = await within(dialog).findByRole("img", { name: alt }, T);
      expect(image.getAttribute("src")).toMatch(/^https:\/\/storage\.invalid\//);
      fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

      fireEvent.click(within(card()).getByRole("button", { name: "Print badge" }));
      const badgeDialog = await screen.findByRole("dialog", { name: "Visitor badge" }, T);
      const badge = await within(badgeDialog).findByRole("region", { name: "Visitor badge" }, T);
      expect(badge).toHaveTextContent(pass.visitorName);
      expect(badge).toHaveTextContent("NB-7");
      expect(badge).toHaveTextContent("Valid until");
      expect(badge).not.toHaveTextContent(pass.purpose);
      expect(badge).not.toHaveTextContent("9800001234");
      expect(within(badge).getByRole("img", { name: alt })).toBeVisible();
      fireEvent.click(within(badgeDialog).getByRole("button", { name: "Print badge" }));
      expect(print).toHaveBeenCalledOnce();
      fireEvent.click(within(badgeDialog).getByRole("button", { name: "Close" }));

      fireEvent.click(photo());
      dialog = await screen.findByRole("dialog", { name: "Visitor photo" }, T);
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove photo" }));
      expect(await screen.findByText("Photo removed", {}, T)).toBeVisible();
      expect(mockDb.visitorPasses.find((p) => p.id === pass.id)!.photoFileId).toBeNull();
    } finally {
      print.mockRestore();
    }
  });

  it("hides the photo button from a reader when there is no photo, but lets them print", async () => {
    const db = freshDb();
    const pass = onSitePass();
    const card = await openCard(pass.visitorName, persona(nb, "teacher"), db);
    await waitFor(
      () => expect(within(card()).getByRole("button", { name: "Print badge" })).toBeEnabled(),
      T,
    );
    expect(within(card()).queryByRole("button", { name: "Photo" })).toBeNull();
  });
});
