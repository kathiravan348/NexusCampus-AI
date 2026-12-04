import type { PortfolioExport } from "@nexus/contracts";
import { mockDb, PORTFOLIO, TENANT } from "@nexus/mocks";
import { ApiRequestError, createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { PortfolioExports } from "./PortfolioExports";

const hooks = vi.hoisted(() => ({
  request: vi.fn<(portfolioId: string, input: unknown) => Promise<unknown>>(),
  requestReset: vi.fn(),
  fileLink: vi.fn<(exportId: string) => Promise<{ url: string; expiresAt: string }>>(),
  fileLinkReset: vi.fn(),
  useReal: false,
}));

vi.mock("@nexus/services", async (importOriginal) => {
  const services = await importOriginal<typeof import("@nexus/services")>();
  return {
    ...services,
    useRequestPortfolioExport(portfolioId: string) {
      const mutation = services.useRequestPortfolioExport(portfolioId);
      if (hooks.useReal) return mutation;
      return {
        ...mutation,
        mutateAsync: (input: Parameters<typeof mutation.mutateAsync>[0]) =>
          hooks.request(portfolioId, input),
        reset: hooks.requestReset,
      };
    },
    usePortfolioExportFileLink() {
      const mutation = services.usePortfolioExportFileLink();
      if (hooks.useReal) return mutation;
      return {
        ...mutation,
        mutateAsync: (exportId: string) => hooks.fileLink(exportId),
        reset: hooks.fileLinkReset,
      };
    },
  };
});

function makeExport(overrides: Partial<PortfolioExport>): PortfolioExport {
  const now = Date.now();
  return {
    id: "pfx-test-1",
    tenantId: TENANT.littleSteps,
    portfolioId: PORTFOLIO.lsIshaan,
    format: "zip",
    status: "ready",
    requestedByProfileId: "rp-ls-teacher",
    requestedAt: new Date(now - 3_600_000).toISOString(),
    readyAt: new Date(now - 3_500_000).toISOString(),
    expiresAt: new Date(now + 2 * 86_400_000).toISOString(),
    otherLearnersExcluded: true,
    ...overrides,
  };
}

function renderExports(portfolioId = PORTFOLIO.lsIshaan) {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  const client = createNexusQueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <AppProviders db={freshDb()} createClient={() => client}>
      <PortfolioExports portfolioId={portfolioId} />
    </AppProviders>,
  );
  return { client };
}

describe("PortfolioExports", () => {
  beforeEach(() => {
    hooks.request.mockReset().mockResolvedValue(undefined);
    hooks.requestReset.mockReset();
    hooks.fileLink.mockReset();
    hooks.fileLinkReset.mockReset();
    hooks.useReal = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to ZIP, requests ZIP and PDF exports, and stays busy while running", async () => {
    let release = () => {};
    hooks.request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(undefined);
        }),
    );
    renderExports();
    const select = await screen.findByLabelText("Export format");
    expect(select).toHaveValue("zip");
    const button = screen.getByRole("button", { name: "Request export" });

    fireEvent.click(button);
    expect(hooks.request).toHaveBeenCalledWith(PORTFOLIO.lsIshaan, { format: "zip" });
    await waitFor(() => expect(button).toBeDisabled());
    await act(async () => release());
    await waitFor(() => expect(button).toBeEnabled());

    fireEvent.change(select, { target: { value: "pdf" } });
    fireEvent.click(button);
    await waitFor(() =>
      expect(hooks.request).toHaveBeenNthCalledWith(2, PORTFOLIO.lsIshaan, { format: "pdf" }),
    );
  });

  it("disables export requests while offline and never calls the hook", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderExports();
    expect(await screen.findByText("Requesting an export needs a connection.")).toBeVisible();
    expect(screen.getByLabelText("Export format")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Request export" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Request export" }));
    expect(hooks.request).not.toHaveBeenCalled();
  });

  it("shows 422 portfolio limit text and shared error on other request failures", async () => {
    hooks.request.mockRejectedValueOnce(
      new ApiRequestError(422, {
        code: "invalid_request",
        message: "Invalid portfolio export field",
        details: [{ path: "portfolio", message: "Invalid portfolio export field" }],
      }),
    );
    renderExports();
    const button = await screen.findByRole("button", { name: "Request export" });
    fireEvent.click(button);
    expect(
      await screen.findByText("This portfolio has too many files for one ZIP."),
    ).toHaveAttribute("role", "alert");

    hooks.request.mockRejectedValueOnce(new TypeError("Network error"));
    fireEvent.click(button);
    expect(await screen.findByText("Something went wrong")).toHaveAttribute("role", "alert");
  });

  it("renders queued PDF, failed, expired, and ready unexpired export rows", async () => {
    const now = Date.now();
    const readyFuture = makeExport({ id: "pfx-ready-future" });
    const readyPast = makeExport({
      id: "pfx-ready-past",
      requestedAt: new Date(now - 9 * 86_400_000).toISOString(),
      readyAt: new Date(now - 9 * 86_400_000).toISOString(),
      expiresAt: new Date(now - 2 * 86_400_000).toISOString(),
    });
    const expiredRow = makeExport({
      id: "pfx-expired",
      status: "expired",
      requestedAt: new Date(now - 10 * 86_400_000).toISOString(),
      readyAt: new Date(now - 10 * 86_400_000).toISOString(),
      expiresAt: new Date(now - 3 * 86_400_000).toISOString(),
    });
    const queuedPdf = makeExport({
      id: "pfx-queued-pdf",
      format: "pdf",
      status: "queued",
      readyAt: null,
      expiresAt: null,
    });
    const failedZip = makeExport({
      id: "pfx-failed-zip",
      format: "zip",
      status: "failed",
      readyAt: null,
      expiresAt: null,
    });
    mockDb.portfolioExports = [readyFuture, readyPast, expiredRow, queuedPdf, failedZip];

    renderExports();
    const list = await screen.findByRole("list", { name: "Exports" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(5);

    expect(within(items[0]!).getByText("Ready")).toBeVisible();
    expect(within(items[0]!).getByText(/^Requested /)).toBeVisible();
    expect(within(items[0]!).getByText(/^Ready /)).toBeVisible();
    expect(within(items[0]!).getByText(/^Available until /)).toBeVisible();
    expect(within(items[0]!).getByRole("button", { name: "Download" })).toBeEnabled();

    expect(within(items[1]!).getByText("Expired")).toBeVisible();
    expect(within(items[1]!).getByText(/^Expired /)).toBeVisible();
    expect(within(items[1]!).queryByRole("button", { name: "Download" })).not.toBeInTheDocument();

    expect(within(items[2]!).getByText("Expired")).toBeVisible();
    expect(within(items[2]!).queryByRole("button", { name: "Download" })).not.toBeInTheDocument();

    expect(within(items[3]!).getByText("PDF file")).toBeVisible();
    expect(within(items[3]!).getByText("Being prepared")).toBeVisible();
    expect(within(items[3]!).getByText("PDF exports are not available yet.")).toBeVisible();
    expect(within(items[3]!).queryByRole("button", { name: "Download" })).not.toBeInTheDocument();

    expect(within(items[4]!).getByText("Failed")).toBeVisible();
    expect(
      within(items[4]!).getByText("This export could not be prepared. Request a new export."),
    ).toBeVisible();
    expect(within(items[4]!).queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("downloads a ready export via window.open without storing or logging the URL", async () => {
    const url = "https://storage.invalid/files/signed-export-token";
    mockDb.portfolioExports = [makeExport({ id: "pfx-downloadable" })];
    hooks.fileLink.mockResolvedValueOnce({
      url,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    const { client } = renderExports();

    const downloadButton = await screen.findByRole("button", { name: "Download" });
    fireEvent.click(downloadButton);

    expect(hooks.fileLink).toHaveBeenCalledExactlyOnceWith("pfx-downloadable");
    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(url, "_blank", "noopener,noreferrer"),
    );
    expect(hooks.fileLinkReset).toHaveBeenCalled();
    expect(screen.queryByText(url)).not.toBeInTheDocument();
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(url);
    expect(JSON.stringify(localStorage)).not.toContain(url);
    expect(JSON.stringify(sessionStorage)).not.toContain(url);
    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(url);
    }
  });

  it("shows 'File not available.' on 404 and shared error on other failures", async () => {
    mockDb.portfolioExports = [makeExport({ id: "pfx-missing" })];
    hooks.fileLink.mockRejectedValueOnce(
      new ApiRequestError(404, { code: "not_found", message: "Not found" }),
    );
    renderExports();

    const downloadButton = await screen.findByRole("button", { name: "Download" });
    fireEvent.click(downloadButton);
    expect(await screen.findByText("File not available.")).toHaveAttribute("role", "alert");

    hooks.fileLink.mockRejectedValueOnce(new TypeError("Offline"));
    fireEvent.click(downloadButton);
    expect(await screen.findByText("Something went wrong")).toHaveAttribute("role", "alert");
  });

  it("requests a ZIP and PDF through MSW and opens the signed ZIP link", async () => {
    hooks.useReal = true;
    mockDb.portfolioExports = [];
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderExports();

    expect(await screen.findByText("No exports yet.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Request export" }));
    const downloadButton = await screen.findByRole("button", { name: "Download" });
    fireEvent.click(downloadButton);
    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/^https:\/\/storage\.invalid\/files\//),
        "_blank",
        "noopener,noreferrer",
      ),
    );

    fireEvent.change(screen.getByLabelText("Export format"), { target: { value: "pdf" } });
    fireEvent.click(screen.getByRole("button", { name: "Request export" }));
    expect(await screen.findByText("PDF exports are not available yet.")).toBeVisible();
  });
});
