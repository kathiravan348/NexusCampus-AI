import type { FamilyPaper, FamilyPaperInput } from "@nexus/contracts";
import { useText, formatDate, formatPhone, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useMe, useFamilyPaper } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState, useRef } from "react";
import { createPortal, flushSync } from "react-dom";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import "./print.css";

type Kind = FamilyPaperInput["kind"];
export function FamilyPrint({ learnerPersonId }: { learnerPersonId: string }) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const manage = useMe().data?.permissions.includes("m14.family.manage");
  const prepare = useFamilyPaper();
  const container = useRef<HTMLDivElement>(null);
  const [paper, setPaper] = useState<(FamilyPaper & { kind: Kind }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"empty" | "failed" | null>(null);
  if (!manage) return null;
  async function print(kind: Kind) {
    if (busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const result = await prepare({ kind, learnerPersonId });
      if (!container.current || !navigator.onLine) return;
      if (!result.rows.length) {
        setError("empty");
        return;
      }
      flushSync(() => setPaper({ ...result, kind }));
      if (
        !container.current ||
        document.body.querySelectorAll(":scope > .family-paper").length !== 1
      ) {
        setError("failed");
        return;
      }
      document.body.classList.add("print-family");
      try {
        window.print();
      } finally {
        document.body.classList.remove("print-family");
      }
    } catch {
      setError("failed");
    } finally {
      setPaper(null);
      setBusy(false);
    }
  }
  const date =
    paper &&
    formatDate(paper.asOf, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      timeZone: "UTC",
    });
  return (
    <div className="flex flex-wrap items-center gap-2" ref={container}>
      {(["contacts", "cards"] as const).map((kind) => (
        <Button
          key={kind}
          variant="secondary"
          size="sm"
          disabled={!online || busy}
          onClick={() => void print(kind)}
        >
          {t(`m14.print.${kind}`)}
        </Button>
      ))}
      {error && <span role="alert">{t(`m14.print.${error}`)}</span>}
      {paper &&
        createPortal(
          <article className="family-paper space-y-4 break-words">
            {paper.kind === "contacts" ? (
              <>
                <h1 className="text-page-title">{t("m14.print.list")}</h1>
                <p>
                  {paper.learner} · {date}
                </p>
                <ol className="list-decimal space-y-2 ps-6">
                  {paper.rows.map((r, i) => (
                    <li key={i}>
                      {r.name} · <bdi dir="ltr">{r.phone && formatPhone(r.phone)}</bdi>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              paper.rows.map((r, i) => (
                <section key={i} className="space-y-2 rounded-md border p-4">
                  <h2 className="text-page-title">
                    {t("m14.print.card")} · {date}
                  </h2>
                  <p>
                    {t("term.learner")} · {paper.learner}
                  </p>
                  <p>
                    {t("m14.print.collector")} · {r.name}
                  </p>
                  <p>{t("m14.print.verify")}</p>
                </section>
              ))
            )}
          </article>,
          document.body,
        )}
    </div>
  );
}
