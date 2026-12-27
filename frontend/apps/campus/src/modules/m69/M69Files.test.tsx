import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp, signInAs } from "../../test/renderApp";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { LearnersTab } from "./LearnersTab";
import { ScanControls } from "./ScanControls";
import { TransferRequestDialog } from "./TransferRequestDialog";
import { TransfersTab } from "./TransfersTab";

const route = "/campus/international";
const T = { timeout: 5000 } as const;
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);

function pdfFile(name: string) {
  return new File([PDF_BYTES], name, { type: "application/pdf" });
}

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("M69 files: passport and visa scan controls and credit transfer requests", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M69")?.load();
  }, 20_000);

  it("uploads passport & visa scans, opens a scan via short-lived link, records a credit transfer with two evidence files, rejects .exe, and leaks no private text", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const profile = mockDb.internationalProfiles.find((p) => p.tenantId === TENANT.northbridge)!;
    const initialPassportCount = profile.passportFileIds.length;
    const visa = mockDb.visaRecords.find(
      (v) => v.tenantId === TENANT.northbridge && v.learnerId === profile.learnerId,
    )!;
    const initialVisaCount = visa.fileIds.length;

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const learnerList = await screen.findByRole("list", { name: "Learners" }, T);
    const card = (
      await within(learnerList).findByText(`Passport ending ${profile.passportLast4}`, {}, T)
    ).closest("li")!;

    // 1. Reject .exe file -> field error, nothing sent.
    fetchSpy.mockClear();
    const passportInput = within(card).getByLabelText("Upload passport scan");
    fireEvent.change(passportInput, {
      target: {
        files: [new File(["MZ"], "bad-scan.exe", { type: "application/x-msdownload" })],
      },
    });
    expect(await within(card).findByText("Choose a PDF, JPEG or PNG file", {}, T)).toBeVisible();
    const sent = fetchSpy.mock.calls.filter(
      ([req, init]) => (req instanceof Request ? req.method : (init?.method ?? "GET")) !== "GET",
    );
    expect(sent).toHaveLength(0);

    // 2. Upload a PDF passport scan -> profile shows one more scan.
    fireEvent.change(passportInput, {
      target: { files: [pdfFile("secret-passport-J7K2.pdf")] },
    });
    const passportNotice = await screen.findByText("Passport scan uploaded", {}, T);
    expect(passportNotice.textContent).not.toContain("secret-passport-J7K2.pdf");
    expect(passportNotice.textContent).not.toContain(profile.passportLast4);
    await waitFor(
      () =>
        expect(within(card).getByText(`${initialPassportCount + 1} passport scans`)).toBeVisible(),
      T,
    );

    // 3. Open the newly uploaded scan -> window.open called once with link and noopener,noreferrer; link not in DOM.
    const openButtons = within(card).getAllByRole("button", { name: /^Open scan/ });
    fireEvent.click(openButtons[openButtons.length - 1]!);
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
    const [openedUrl, target, features] = openSpy.mock.calls[0]!;
    expect(typeof openedUrl).toBe("string");
    expect(openedUrl).toMatch(/^https:\/\/storage\.invalid\/m69\//);
    expect(target).toBe("_blank");
    expect(features).toBe("noopener,noreferrer");
    expect(document.body.innerHTML).not.toContain(openedUrl as string);

    // 4. Expand visas and upload a PDF visa scan -> visa record shows one more file.
    fireEvent.click(within(card).getByRole("button", { name: "Show visas" }));
    const visaList = await within(card).findByRole("list", { name: "Visa records" }, T);
    const visaItem = visaList.querySelector("li")!;
    fireEvent.change(within(visaItem).getByLabelText("Upload visa scan"), {
      target: { files: [pdfFile("secret-visa-9911.pdf")] },
    });
    const visaNotice = await screen.findByText("Visa scan uploaded", {}, T);
    expect(visaNotice.textContent).not.toContain("secret-visa-9911.pdf");
    await waitFor(
      () =>
        expect(within(visaItem).getByText(`${initialVisaCount + 1} files on record`)).toBeVisible(),
      T,
    );

    // 5. Switch to Credit transfers tab and record a request with two evidence files.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Credit transfers" }));
    await screen.findByRole("list", { name: "Credit transfers" }, T);
    fireEvent.click(screen.getByRole("button", { name: "Record transfer request" }));
    const dialog = await screen.findByRole("dialog", { name: "Record credit transfer request" }, T);
    await waitFor(
      () =>
        expect(
          within(dialog).getByLabelText("Learner").querySelectorAll("option").length,
        ).toBeGreaterThan(0),
      T,
    );
    fireEvent.change(within(dialog).getByLabelText("Learner"), {
      target: { value: profile.learnerId },
    });
    fireEvent.change(within(dialog).getByLabelText("External institution"), {
      target: { value: "Alpine Institute" },
    });
    fireEvent.change(within(dialog).getByLabelText("External course"), {
      target: { value: "Linear Algebra II" },
    });
    fireEvent.change(within(dialog).getByLabelText("External credits"), {
      target: { value: "4.5" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Evidence files/), {
      target: {
        files: [pdfFile("transcript-evidence-1.pdf"), pdfFile("syllabus-evidence-2.pdf")],
      },
    });
    expect(await within(dialog).findByText("2 evidence files attached", {}, T)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save request" }));

    const transferNotice = await screen.findByText("Request recorded", {}, T);
    const createdCard = (await screen.findByText("Alpine Institute", {}, T)).closest("li")!;
    expect(within(createdCard).getByText("Linear Algebra II")).toBeVisible();
    expect(within(createdCard).getByText("Requested")).toBeVisible();
    expect(within(createdCard).getByText("2 evidence files")).toBeVisible();

    // 6. Privacy check: live regions and console output contain no file name, sha256, reference, institution or course text.
    const sensitive = [
      "secret-passport-J7K2.pdf",
      "secret-visa-9911.pdf",
      "transcript-evidence-1.pdf",
      "syllabus-evidence-2.pdf",
      "bad-scan.exe",
      "Alpine Institute",
      "Linear Algebra II",
      profile.passportLast4,
      openedUrl as string,
    ];
    const liveText = [
      transferNotice.textContent ?? "",
      ...screen.queryAllByRole("status").map((el) => el.textContent ?? ""),
      ...screen.queryAllByRole("alert").map((el) => el.textContent ?? ""),
    ].join(" ");
    const consoleText = consoleSpies
      .flatMap((spy) => spy.mock.calls.flat().map((arg) => String(arg)))
      .join(" ");
    for (const token of sensitive) {
      expect(liveText).not.toContain(token);
      expect(consoleText).not.toContain(token);
    }
    expect(liveText).not.toMatch(/[a-f0-9]{64}/);
    expect(consoleText).not.toMatch(/[a-f0-9]{64}/);
  }, 25_000);

  it("disables every scan and transfer request control when offline and sends nothing", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    signInAs(persona(TENANT.northbridge, "admin"));
    try {
      render(
        <AppProviders
          db={freshDb()}
          createClient={() =>
            createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <LearnerNamesProvider>
            <LearnersTab />
            <TransfersTab />
          </LearnerNamesProvider>
        </AppProviders>,
      );

      await screen.findByText("Passport ending J7K2", {}, T);
      await screen.findByText("Applied statistics", {}, T);
      fireEvent.click(screen.getAllByRole("button", { name: "Show visas" })[0]!);
      await screen.findByRole("list", { name: "Visa records" }, T);

      fetchSpy.mockClear();
      setOnline(online, false);

      for (const input of screen.getAllByLabelText(/^Upload (passport|visa) scan$/)) {
        expect(input).toBeDisabled();
      }
      for (const btn of screen.getAllByRole("button", { name: /^Open scan/ })) {
        expect(btn).toBeDisabled();
      }
      expect(screen.getByRole("button", { name: "Record transfer request" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThanOrEqual(2);

      fireEvent.click(screen.getByRole("button", { name: "Record transfer request" }));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      setOnline(online, true);
    }
  }, 15_000);

  it.each(["teacher", "learner", "guardian"] as const)(
    "hides scan and transfer request controls for a %s",
    async (role) => {
      const profile = mockDb.internationalProfiles.find((p) => p.tenantId === TENANT.northbridge)!;
      const visa = mockDb.visaRecords.find((v) => v.tenantId === TENANT.northbridge)!;
      signInAs(persona(TENANT.northbridge, role));
      const { container } = render(
        <AppProviders
          db={freshDb()}
          createClient={() =>
            createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <ScanControls kind="passport" profile={profile} onNotice={vi.fn()} />
          <ScanControls kind="visa" visa={visa} onNotice={vi.fn()} />
          <TransferRequestDialog onNotice={vi.fn()} />
        </AppProviders>,
      );

      await waitFor(() => expect(container.textContent).toBe(""), T);
      expect(screen.queryByLabelText("Upload passport scan")).toBeNull();
      expect(screen.queryByLabelText("Upload visa scan")).toBeNull();
      expect(screen.queryByRole("button", { name: /^Open scan/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Record transfer request" })).toBeNull();
    },
  );
});
