import type { LaunchReport, LaunchStepKey } from "@nexus/contracts";
import { useControlText, type ControlMessageKey } from "@nexus/i18n/control";
import { useControlFormat } from "../../app/format";

const LABEL: Record<LaunchStepKey, ControlMessageKey> = {
  imports: "p15.launch.imports",
  training: "p15.launch.training",
  firstRollCall: "p15.launch.rollCall",
  firstBilling: "p15.launch.billing",
};

/** What the customer signed off, from its own server: counts and days only (NEX-817). */
export function LaunchProgress({ reports }: { readonly reports: readonly LaunchReport[] }) {
  const t = useControlText();
  const fmt = useControlFormat();
  const sum = (pick: (row: LaunchReport) => number) =>
    reports.reduce((all, row) => all + pick(row), 0);
  const total = sum((row) => row.institutions);
  return (
    <section className="space-y-1 border-t border-border-default pt-3">
      <h3 className="text-body font-medium text-text-primary">{t("p15.launch.heading")}</h3>
      {reports.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("p15.launch.none")}</p>
      ) : (
        <>
          <p className="text-body-sm text-text-secondary">
            {t("p15.launch.live", { live: sum((row) => row.live), total })}
          </p>
          <dl className="space-y-1 text-body-sm">
            {(Object.keys(LABEL) as LaunchStepKey[]).map((key) => {
              const steps = reports.flatMap((row) => row.steps.filter((step) => step.key === key));
              const signed = steps.reduce((all, step) => all + step.signed, 0);
              const last = steps
                .map((step) => step.lastSignedOn ?? "")
                .sort()
                .at(-1);
              return (
                <div key={key} className="flex flex-wrap justify-between gap-x-4">
                  <dt>{t(LABEL[key])}</dt>
                  <dd className="text-text-secondary">
                    {t("p15.launch.signed", { signed, total })}
                    {last && ` · ${t("p15.launch.last", { date: fmt.date(last) })}`}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      )}
    </section>
  );
}
