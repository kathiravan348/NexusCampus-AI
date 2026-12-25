import type { JourneyView } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";

/**
 * Printable backup attendance sheet for the whole journey (`data-print-area`, light colours for paper).
 * Contains only place names and participant roster — never sealed reasons or coordinates.
 */
export function JourneyPrintSheet({ view }: { readonly view: JourneyView }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const [open, setOpen] = useState(false);

  if (view.checkpoints.length === 0) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11">
          {t("m66.journey.printButton")}
        </Button>
      }
      title={t("m66.journey.printTitle")}
    >
      <div className="space-y-4">
        <section
          data-print-area
          data-theme="light"
          aria-label={t("m66.journey.printTitle")}
          className="space-y-3 rounded-lg border border-border-strong bg-bg-surface p-4 text-text-primary"
        >
          <header className="space-y-1 border-b border-border-default pb-2">
            <h4 className="text-section-title font-semibold">{view.tripTitle}</h4>
            <p className="text-body-sm text-text-secondary">
              {t("m66.journey.printVersion", { version: view.tripVersion })} ·{" "}
              {t("m66.journey.printRoster", { count: view.participants.length })}
            </p>
          </header>
          <ol className="space-y-2">
            {view.checkpoints.map((cp) => (
              <li
                key={cp.id}
                className="space-y-1.5 rounded-md border border-border-default p-2.5 text-body-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold">
                    {cp.position + 1}. {cp.name} ({t(`m66.journey.kind.${camel(cp.kind)}`)})
                  </span>
                  <span className="text-text-secondary">
                    {cp.place}
                    {cp.plannedAt
                      ? ` · ${formatDateTime(cp.plannedAt, { locale: safeLocale, timeZone })}`
                      : ""}
                  </span>
                </div>
                <p className="text-text-secondary">
                  {t("m66.journey.counts", {
                    expected: cp.expectedCount,
                    confirmed: cp.confirmedCount,
                    missing: cp.missingCount,
                  })}{" "}
                  · {cp.cleared ? t("m66.journey.cleared") : t("m66.journey.notCleared")}
                </p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {cp.people.map((p) => (
                    <li
                      key={`${cp.id}:${p.kind}:${p.refId}`}
                      className="flex items-center justify-between gap-2 border-b border-border-default py-1"
                    >
                      <span>
                        {p.name} ({t(`m66.journey.personKind.${p.kind}`)}
                        {p.roleLabel ? ` · ${p.roleLabel}` : ""})
                      </span>
                      <span>{t(`m66.journey.status.${p.status}`)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="primary"
            className="min-h-11"
            onClick={() => window.print()}
          >
            {t("m66.journey.printAction")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
