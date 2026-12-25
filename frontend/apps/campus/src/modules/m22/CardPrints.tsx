import type { ReportCardPrint, ReportCardPrintInput } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useReportCardPrint } from "@nexus/services";
import { Button, Paper, printPaper } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { PaperTables } from "../../app/PaperTables";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx, type XlsxCell } from "../../app/xlsx";
import "./papers.css";

type Card = ReportCardPrint["cards"][number];

export interface CardPrintsProps {
  /** Chosen cards, or the learner whose transcript it is. */
  readonly of: { readonly cardIds: readonly string[] } | { readonly learnerId: string };
}

/** Report cards or a transcript, printed (or as PDF) or as Excel (NEX-813). */
export function CardPrints({ of }: CardPrintsProps) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useReportCardPrint();
  const owner = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<ReportCardPrint>();
  const transcript = "learnerId" in of;
  const title = t(transcript ? "m22.print.transcript" : "m22.print.card");

  const marks = (value: number | null) =>
    value === null
      ? t("m22.view.noMark")
      : t("m22.view.percent", { value: formatNumber(value, locale, { maximumFractionDigits: 2 }) });
  const about = (card: Card) =>
    [card.className, card.periodName, card.academicYear].filter(Boolean).join(" · ");
  const table = (card: Card) => ({
    head: [
      t("m22.view.subject"),
      t("m22.view.grade"),
      t("m22.view.marks"),
      ...(transcript ? [] : [t("m22.print.remark")]),
    ],
    rows: card.lines.map((line) => [
      line.subjectName,
      line.grade,
      marks(line.marksPercent),
      ...(transcript ? [] : [line.remark]),
    ]),
  });
  const sheet = (cards: readonly Card[]): XlsxCell[][] => [
    [
      t("m22.print.number"),
      t("m22.filter.learner"),
      t("m22.filter.group"),
      t("m22.print.year"),
      t("m22.list.term"),
      t("m22.view.subject"),
      t("m22.view.grade"),
      t("m22.view.marks"),
    ],
    ...cards.flatMap((card) =>
      card.lines.map((line) => [
        card.learnerNumber,
        card.learnerName,
        card.className,
        card.academicYear,
        card.periodName,
        line.subjectName,
        line.grade,
        line.marksPercent,
      ]),
    ),
  ];

  async function make(output: ReportCardPrintInput["output"]) {
    await action.run(async () => {
      try {
        const print = await prepare.mutateAsync({
          output,
          cardIds: "cardIds" in of ? [...of.cardIds] : null,
          learnerId: "learnerId" in of ? of.learnerId : null,
        });
        if (!owner.current) return;
        if (output === "print") {
          flushSync(() => setCopy(print));
          await printPaper(owner.current);
          return;
        }
        downloadXlsx(transcript ? "transcript" : "report-cards", sheet(print.cards));
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m22.print.done");
  }

  const nameOf = (card: Card) => (
    <h2 className="font-semibold">
      {card.learnerName} · {card.learnerNumber}
    </h2>
  );
  const dateOf = (card: Card) =>
    card.publishedAt && (
      <p>
        {t("m22.list.publishedAt", {
          date: formatDateTime(card.publishedAt, { locale, timeZone: runtime.timeZone }),
        })}
      </p>
    );
  return (
    <div ref={owner} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={title}>
        <span className="text-body font-semibold">{title}</span>
        {(["print", "xlsx"] as const).map((output) => (
          <Button
            key={output}
            size="sm"
            variant="secondary"
            disabled={action.disabled}
            onClick={() => void make(output)}
          >
            {t(output === "print" ? "m22.print.print" : "m22.print.excel")}
          </Button>
        ))}
      </div>
      <ActionResult action={action} />
      {copy && (
        <Paper
          printOnly
          sensitive
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          className="report-paper"
        >
          {transcript ? (
            <>
              <h1 className="text-page-title">{title}</h1>
              {nameOf(copy.cards[0]!)}
              {copy.cards.map((card) => (
                <section key={card.id} className="report-paper-term space-y-2">
                  <h3 className="font-semibold">{about(card)}</h3>
                  {dateOf(card)}
                  <PaperTables tables={[table(card)]} />
                </section>
              ))}
              <p className="pt-10">{t("m22.print.signature")}: </p>
            </>
          ) : (
            copy.cards.map((card) => (
              <section key={card.id} className="report-paper-card space-y-2">
                <h1 className="text-page-title">{title}</h1>
                {nameOf(card)}
                <p>{about(card)}</p>
                {card.status === "approved" ? <p>{t("m22.print.notPublished")}</p> : dateOf(card)}
                <PaperTables tables={[table(card)]} />
                {card.overallRemark && (
                  <p>
                    <strong>{t("m22.view.overall")}:</strong> {card.overallRemark}
                  </p>
                )}
                <p className="pt-10">{t("m22.print.signature")}: </p>
              </section>
            ))
          )}
        </Paper>
      )}
    </div>
  );
}
