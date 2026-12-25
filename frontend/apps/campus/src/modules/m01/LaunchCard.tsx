import type { Institution, InstitutionLaunch, LaunchStepKey } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useLaunch, useSignLaunchStep } from "@nexus/services";
import { Badge, Button, Card } from "@nexus/ui-core";
import { Link } from "react-router";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";

/** Each step: its text, what is counted, where the work is done, and whether signing needs a record. */
const STEPS: Record<
  LaunchStepKey,
  { label: MessageKey; count?: MessageKey; to?: string; needsRecord?: true }
> = {
  imports: { label: "m01.launch.imports", count: "m01.launch.importCount", to: "/import" },
  training: { label: "m01.launch.training" },
  firstRollCall: {
    label: "m01.launch.rollCall",
    count: "m01.launch.rollCallCount",
    to: "/attendance",
    needsRecord: true,
  },
  firstBilling: {
    label: "m01.launch.billing",
    count: "m01.launch.billingCount",
    to: "/fees",
    needsRecord: true,
  },
};

/** The launch steps the institution signs off (NEX-817, L0). Nexus sees the counts and days only. */
export function LaunchCard({ institution }: { readonly institution: Institution }) {
  const t = useText();
  const { locale } = useRuntime();
  const launch = useLaunch(institution.id);
  const sign = useSignLaunchStep(institution.id);
  const action = useOnlineAction();
  // The card is extra help on this page: without an answer the rest of the page still works.
  if (!launch.data) return null;

  const day = (signedOn: string) =>
    formatDate(`${signedOn}T00:00:00Z`, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      timeZone: "UTC",
    });
  const change = ({ key, signedOn }: InstitutionLaunch["steps"][number]) =>
    void action.run(
      () => sign.mutateAsync({ step: key, signed: signedOn === null }),
      signedOn === null ? "m01.launch.signedDone" : "m01.launch.takenBackDone",
    );

  return (
    <Card title={t("m01.launch.title")}>
      <div className="space-y-4">
        <p className="text-body-sm text-text-secondary">{t("m01.launch.intro")}</p>
        <ul className="divide-y divide-border-default">
          {launch.data.steps.map((step) => {
            const { label, count, to, needsRecord } = STEPS[step.key];
            const waits = !!needsRecord && !step.count;
            return (
              <li key={step.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 basis-56 text-body-sm">
                  <span className="text-text-primary">{t(label)}</span>
                  {count && to && step.count !== null && (
                    <Link to={to} className="block w-fit text-text-secondary underline">
                      {t(count, { count: step.count })}
                    </Link>
                  )}
                </div>
                {step.signedOn ? (
                  <Badge tone="success">
                    {t("m01.launch.signedOn", { date: day(step.signedOn) })}
                  </Badge>
                ) : (
                  <Badge tone="neutral">{t(waits ? "m01.launch.waits" : "m01.launch.open")}</Badge>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t(step.signedOn ? "m01.launch.takeBackStep" : "m01.launch.signStep", {
                    step: t(label),
                  })}
                  disabled={action.disabled || (step.signedOn === null && waits)}
                  onClick={() => change(step)}
                >
                  {t(step.signedOn ? "m01.launch.takeBack" : "m01.launch.sign")}
                </Button>
              </li>
            );
          })}
        </ul>
        <ActionResult action={action} />
      </div>
    </Card>
  );
}
