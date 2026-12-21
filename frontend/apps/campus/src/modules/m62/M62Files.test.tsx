import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/wellbeing";
const T = { timeout: 5000 } as const;

function pdfFile(name: string) {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], name, {
    type: "application/pdf",
  });
}

function oversizedPdf(name: string) {
  const file = new File(["x"], name, { type: "application/pdf" });
  Object.defineProperty(file, "size", { value: 11 * 1024 * 1024 });
  return file;
}

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function setOnlyCustomRole(
  tenantId: string,
  userId: string,
  name: string,
  permissions: readonly string[],
) {
  const roleId = `role-m62-files-${name.toLowerCase().replace(/\s+/g, "-")}-${tenantId}`;
  const templateRole = mockDb.roles.find((r) => r.tenantId === tenantId)!;
  const templateAssign = mockDb.roleAssignments.find((a) => a.tenantId === tenantId)!;
  mockDb.roles.push({
    ...templateRole,
    id: roleId,
    name,
    system: false,
    permissions: [...permissions],
  });
  for (let i = mockDb.roleAssignments.length - 1; i >= 0; i--) {
    const a = mockDb.roleAssignments[i]!;
    if (a.tenantId === tenantId && a.userId === userId) mockDb.roleAssignments.splice(i, 1);
  }
  mockDb.roleAssignments.push({
    ...templateAssign,
    id: `ra-${roleId}`,
    userId,
    roleId,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
  });
}

function ensureSettingOff(tenantId: string) {
  const setting = mockDb.riskSignalSettings.find((s) => s.tenantId === tenantId);
  if (setting) {
    setting.enabled = false;
    setting.piaFileId = null;
    return;
  }
  mockDb.riskSignalSettings.push({
    tenantId,
    enabled: false,
    piaFileId: null,
    changedByStaffProfileId: null,
    changedAt: null,
  });
}

function countRequests(
  spy: { mock: { calls: [URL | RequestInfo, RequestInit?][] } },
  method: string,
  match: (url: string) => boolean,
) {
  return spy.mock.calls.filter(([req, init]) => {
    const url = req instanceof Request ? req.url : String(req);
    const reqMethod = (init?.method ?? (req instanceof Request ? req.method : "GET")).toUpperCase();
    return reqMethod === method.toUpperCase() && match(url);
  });
}

describe("M62 PIA file upload on the risk-signal switch (D225)", () => {
  it("uploads a PDF, switches on with that file id, validates missing/wrong-type/oversized files, and opens PIA link", async () => {
    const db = freshDb();
    ensureSettingOff(TENANT.northbridge);
    const user = persona(TENANT.northbridge, "teacher");
    setOnlyCustomRole(TENANT.northbridge, user.userId, "Safeguarding lead", [
      "m62.safeguarding.manage",
      "m13.learner.read",
    ]);
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: user, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Risk signals" }, T));
      expect(await screen.findByText("Risk signals are off", {}, T)).toBeVisible();

      fireEvent.click(await screen.findByRole("button", { name: "Switch on" }, T));
      const dialog = await screen.findByRole("dialog", { name: "Switch on AI risk signals" }, T);

      // Submit without a file → validation error, sends nothing.
      fetchSpy.mockClear();
      fireEvent.click(within(dialog).getByRole("button", { name: "Switch on" }));
      expect(
        await within(dialog).findByText("Upload the privacy impact assessment", {}, T),
      ).toBeVisible();
      expect(countRequests(fetchSpy, "POST", (u) => u.includes("/wellbeing-files"))).toHaveLength(
        0,
      );
      expect(
        countRequests(fetchSpy, "PUT", (u) => u.includes("/risk-signal-setting")),
      ).toHaveLength(0);

      // Wrong type (.txt) and 11 MB PDF → field errors, uploads nothing.
      const fileInput =
        within(dialog).getByLabelText<HTMLInputElement>(/Privacy impact assessment/);
      fireEvent.change(fileInput, {
        target: { files: [new File(["nope"], "pia.txt", { type: "text/plain" })] },
      });
      expect(
        await within(dialog).findByText("Choose a PDF, JPEG or PNG file", {}, T),
      ).toBeVisible();

      fireEvent.change(fileInput, {
        target: { files: [oversizedPdf("pia-huge.pdf")] },
      });
      expect(await within(dialog).findByText("File must be 10 MB or smaller", {}, T)).toBeVisible();
      expect(countRequests(fetchSpy, "POST", (u) => u.includes("/wellbeing-files"))).toHaveLength(
        0,
      );

      // Valid PDF → upload, complete, switch on with returned file id.
      fetchSpy.mockClear();
      fireEvent.change(fileInput, {
        target: { files: [pdfFile("pia-signed.pdf")] },
      });
      expect(await within(dialog).findByText("Uploaded", {}, T)).toBeVisible();

      fireEvent.click(within(dialog).getByRole("button", { name: "Switch on" }));
      expect(await screen.findByText("Risk signal setting updated", {}, T)).toBeVisible();
      expect(await screen.findByText("Risk signals are on", {}, T)).toBeVisible();
      expect(await screen.findByText("PIA on file", {}, T)).toBeVisible();

      const uploads = countRequests(fetchSpy, "POST", (u) =>
        u.endsWith("/wellbeing-files/uploads"),
      );
      const completes = countRequests(fetchSpy, "POST", (u) =>
        /\/wellbeing-files\/[^/]+\/complete$/.test(u),
      );
      const puts = countRequests(fetchSpy, "PUT", (u) => u.endsWith("/risk-signal-setting"));
      expect(uploads).toHaveLength(1);
      expect(completes).toHaveLength(1);
      expect(puts).toHaveLength(1);

      const completeUrl =
        completes[0]![0] instanceof Request ? completes[0]![0].url : String(completes[0]![0]);
      const completedId = completeUrl.split("/wellbeing-files/")[1]!.replace("/complete", "");
      const putReq = puts[0]![0];
      const putBody = JSON.parse(
        putReq instanceof Request ? await putReq.clone().text() : String(puts[0]![1]?.body ?? ""),
      ) as { enabled: boolean; piaFileId: string | null };
      expect(putBody).toEqual({ enabled: true, piaFileId: completedId });

      // Open PIA calls the file link endpoint and opens in a new tab.
      fetchSpy.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Open PIA" }));
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
      expect(openSpy.mock.calls[0]![1]).toBe("_blank");
      expect(openSpy.mock.calls[0]![2]).toBe("noopener,noreferrer");
      expect(
        countRequests(fetchSpy, "GET", (u) => u.endsWith(`/wellbeing-files/${completedId}/file`)),
      ).toHaveLength(1);
    } finally {
      openSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("disables the PIA file field and the switch offline with Needs a connection", async () => {
    const db = freshDb();
    ensureSettingOff(TENANT.northbridge);
    const user = persona(TENANT.northbridge, "teacher");
    setOnlyCustomRole(TENANT.northbridge, user.userId, "Safeguarding lead", [
      "m62.safeguarding.manage",
    ]);
    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: user, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Risk signals" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "Switch on" }, T));
      const dialog = await screen.findByRole("dialog", { name: "Switch on AI risk signals" }, T);
      const fileInput =
        within(dialog).getByLabelText<HTMLInputElement>(/Privacy impact assessment/);
      expect(fileInput).not.toBeDisabled();

      setOnline(onlineSpy, false);
      expect(fileInput).toBeDisabled();
      expect(within(dialog).getByText("Needs a connection")).toBeVisible();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      expect(screen.getByRole("button", { name: "Switch on" })).toBeDisabled();
      expect(screen.getByText("Needs a connection")).toBeVisible();
    } finally {
      onlineSpy.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("shows no switch and no Open PIA button to a counsellor-only role", async () => {
    const db = freshDb();
    const user = persona(TENANT.riverside, "teacher");
    setOnlyCustomRole(TENANT.riverside, user.userId, "Counsellor", [
      "m62.counselling.manage",
      "m13.learner.read",
    ]);
    renderApp(route, { as: user, modules: MODULES, db });
    expect(await screen.findByRole("tab", { name: "Counselling" }, T)).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Risk signals" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch on" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch off" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open PIA" })).not.toBeInTheDocument();
  });
});
