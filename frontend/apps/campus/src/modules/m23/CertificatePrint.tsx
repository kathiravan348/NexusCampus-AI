import type { DocumentPrint } from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useDocumentPrint } from "@nexus/services";
import { Button, Paper, printPaper } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import "./papers.css";

function sentenceOf({ kind, content }: DocumentPrint): MessageKey {
  if (kind === "study" && content.leftOn !== null) return "m23.paper.says.studied";
  return `m23.paper.says.${kind}`;
}

/** Prints a certificate from the facts of its issue day (NEX-814, D323). */
export function CertificatePrint({ documentId }: { readonly documentId: string }) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useDocumentPrint();
  const owner = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<DocumentPrint>();
  const day = (value: string | null) => (value === null ? "" : formatDate(value, { locale }));

  async function print() {
    await action.run(async () => {
      try {
        const paper = await prepare.mutateAsync(documentId);
        if (!owner.current) return;
        flushSync(() => setCopy(paper));
        await printPaper(owner.current);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m23.paper.done");
  }

  const facts = copy?.content;
  const rows: readonly (readonly [MessageKey, string | null])[] = facts
    ? [
        ["m23.paper.name", facts.learnerName],
        ["m23.paper.number", facts.learnerNumber],
        ["m23.paper.born", day(facts.dateOfBirth)],
        ["m23.paper.class", facts.className],
        ["m23.paper.year", facts.academicYear],
        ["m23.paper.admitted", day(facts.admittedOn)],
        ["m23.paper.left", day(facts.leftOn)],
        [
          "m23.paper.paid",
          facts.paid.map((row) => formatMoney(row.amount, row.currency, locale)).join(", "),
        ],
        ["m23.paper.conduct", facts.conduct],
        ["m23.paper.reason", facts.reason],
        ["m23.paper.purpose", facts.purpose],
      ]
    : [];
  return (
    <div ref={owner} className="space-y-2">
      <Button variant="secondary" disabled={action.disabled} onClick={() => void print()}>
        {t("m23.paper.print")}
      </Button>
      <ActionResult action={action} />
      {copy && facts && (
        <Paper
          printOnly
          format="a4"
          heading={facts.institutionName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          className="certificate-paper"
        >
          <address className="not-italic">
            {[facts.campusName, ...facts.address].filter(Boolean).join(", ")}
          </address>
          <p className="flex justify-between gap-4">
            <span>
              {t("m23.view.number")}: <bdi>{copy.number}</bdi>
            </span>
            <span>
              {t("m23.view.issuedOn")}: {day(copy.issuedOn)}
            </span>
          </p>
          <h1 className="py-6 text-center text-page-title">{t(`m23.kind.${copy.kind}`)}</h1>
          <p>
            {t(sentenceOf(copy), {
              name: facts.learnerName,
              institution: facts.institutionName,
              year: facts.academicYear,
              from: day(facts.admittedOn),
              to: day(facts.leftOn),
            })}
          </p>
          <table>
            <tbody>
              {rows.map(
                ([label, value]) =>
                  value && (
                    <tr key={label}>
                      <th scope="row">{t(label)}</th>
                      <td>{value}</td>
                    </tr>
                  ),
              )}
            </tbody>
          </table>
          <p className="pt-16">{t("m23.paper.signature")}: </p>
          <p className="text-body-sm">
            {t("m23.view.code")}: <bdi>{copy.verificationCode}</bdi>
          </p>
        </Paper>
      )}
    </div>
  );
}
