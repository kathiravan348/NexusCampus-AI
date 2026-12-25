import { render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { I18nProvider, loadCatalog } from "@nexus/i18n";
import { Paper, printPaper } from "./Paper";

it.each([
  ["en", "Confidential"],
  ["hi", "गोपनीय"],
  ["ta", "ரகசியம்"],
  ["ar", "Confidential"],
  ["en-XA", ""],
] as const)("marks private stationery in %s", async (locale, label) => {
  if (locale === "hi" || locale === "ta") await loadCatalog(locale);
  render(
    <I18nProvider locale={locale}>
      <Paper format="receipt58" heading="Example" locale={locale} sensitive draft>
        123
      </Paper>
    </I18nProvider>,
  );
  const page = screen.getByRole("article");
  expect(page).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
  expect(page).toHaveAttribute("data-paper", "receipt58");
  expect(page).toHaveTextContent("Example");
  if (label) expect(page).toHaveTextContent(label);
});
it("isolates the dialog and clears print state even when printing fails", async () => {
  const view = render(
    <I18nProvider locale="en">
      <Paper printOnly format="letter" heading={null} locale="en">
        123
      </Paper>
    </I18nProvider>,
  );
  const print = vi.spyOn(window, "print").mockImplementation(() => {
    expect(document.body).toHaveClass("printing-paper");
    expect(document.querySelectorAll("[data-print-active]")).toHaveLength(1);
    throw new Error("printer");
  });
  try {
    await expect(printPaper(view.container)).rejects.toThrow("printer");
    expect(document.body).not.toHaveClass("printing-paper");
    expect(document.querySelector("[data-print-active]")).toBeNull();
    view.unmount();
    await expect(printPaper(view.container)).rejects.toThrow();
    expect(print).toHaveBeenCalledTimes(1);
  } finally {
    print.mockRestore();
  }
});

it("refuses concurrent private copies", async () => {
  const view = render(
    <I18nProvider locale="en">
      <Paper printOnly format="a4" heading={null} locale="en">
        1
      </Paper>
      <Paper printOnly format="card" heading={null} locale="en">
        2
      </Paper>
    </I18nProvider>,
  );
  await expect(printPaper(view.container)).rejects.toThrow("Missing print surface");
  expect(document.body).not.toHaveClass("printing-paper");
});
