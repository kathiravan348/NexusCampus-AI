import { BehaviourKindSchema, type BehaviourKind, type BehaviourPoint } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useBehaviourPoints } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

const KIND_TONE: Readonly<Record<BehaviourKind, "success" | "warning">> = {
  positive: "success",
  negative: "warning",
};

/** Behaviour points (M62, `m62.behaviour.read`): append-only ledger with signed badges. */
export function PointsTab() {
  const t = useText();
  const [kind, setKind] = useState<BehaviourKind | "">("");
  const points = useBehaviourPoints(kind === "" ? {} : { kind });

  const options = [
    { value: "", label: t("m62.filter.allKinds") },
    ...BehaviourKindSchema.options.map((value) => ({
      value,
      label: t(`m62.point.kind.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m62.tab.points")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m62.filter.kind")}
          options={options}
          value={kind}
          onChange={(event) => setKind(event.target.value as BehaviourKind | "")}
        />
      </div>
      {!points.data ? (
        <TimeQueryState query={points} />
      ) : points.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m62.tab.points")} className="grid gap-2 sm:grid-cols-2">
          {points.data.items.map((point) => (
            <PointCard key={point.id} point={point} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PointCard({ point }: { readonly point: BehaviourPoint }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learner = usePatientName("learner", point.learnerId);
  const signed = point.points > 0 ? `+${point.points}` : String(point.points);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <Badge tone={KIND_TONE[point.kind]}>
          {t("m62.point.badge", { signed, kind: t(`m62.point.kind.${camel(point.kind)}`) })}
        </Badge>
      </div>
      <p className="text-body-sm font-medium text-text-primary">{point.category}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m62.point.awardedAt", {
          time: formatDateTime(point.awardedAt, { locale: safeLocale, timeZone }),
        })}
      </p>
      {point.note && <p className="text-body-sm">{point.note}</p>}
    </li>
  );
}
