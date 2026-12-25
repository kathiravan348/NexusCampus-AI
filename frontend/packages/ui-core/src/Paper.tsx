import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { getDirection, useText } from "@nexus/i18n";
import "./Paper.css";

export type PaperFormat = "a4" | "letter" | "receipt58" | "receipt80" | "card";
export interface PaperProps {
  readonly format: PaperFormat;
  readonly locale: string;
  readonly heading: string | null;
  readonly logoUrl?: string | null;
  readonly sensitive?: boolean;
  readonly draft?: boolean;
  /** Mount only between fresh authorization and the end of the print dialog. */
  readonly printOnly?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Paper({
  format,
  locale,
  heading,
  logoUrl,
  sensitive,
  draft,
  printOnly,
  className,
  children,
}: PaperProps) {
  const t = useText();
  const mark = [draft && t("common.paper.draft"), sensitive && t("common.paper.private")]
    .filter(Boolean)
    .join(" · ");
  const page = (
    <article
      lang={locale}
      dir={getDirection(locale)}
      data-paper={format}
      data-print-only={printOnly || undefined}
      className={["paper-layout space-y-3 break-words", className].filter(Boolean).join(" ")}
    >
      {mark && (
        <div aria-hidden="true" className="paper-mark font-semibold">
          {mark}
        </div>
      )}
      <header className="flex flex-wrap items-center gap-2 border-b pb-2">
        {logoUrl && (
          <img
            alt=""
            src={logoUrl}
            referrerPolicy="no-referrer"
            className="h-8 max-w-full object-contain"
          />
        )}
        {heading && <bdi className="min-w-0 flex-1 font-semibold">{heading}</bdi>}
        {mark && <strong className="text-body-sm">{mark}</strong>}
      </header>
      {children}
    </article>
  );
  return printOnly ? createPortal(page, document.body) : page;
}

/** A fresh, isolated portal is required. Do not print a second request's private content. */
export async function printPaper(owner: HTMLElement) {
  const selector = ":scope > [data-print-only]";
  const pages = document.body.querySelectorAll<HTMLElement>(selector);
  const page = pages[0];
  if (!page || pages.length !== 1) throw new Error("Missing print surface");
  const logo = page.querySelector("img");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all([
        logo?.decode?.().catch(() => logo.removeAttribute("src")),
        document.fonts?.ready,
      ]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Print resources unavailable")), 10000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  if (
    !owner.isConnected ||
    !navigator.onLine ||
    !page.isConnected ||
    document.body.querySelectorAll(selector).length !== 1 ||
    document.body.classList.contains("printing-paper")
  )
    throw new Error("Print unavailable");
  page.setAttribute("data-print-active", "");
  document.body.classList.add("printing-paper");
  try {
    window.print();
  } finally {
    page.removeAttribute("data-print-active");
    document.body.classList.remove("printing-paper");
  }
}
