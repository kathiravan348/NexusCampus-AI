import { BehaviourKindSchema, type BehaviourKind, type BehaviourPoint } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useAwardBehaviourPoint, useBehaviourPoints } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { IncidentForm } from "./IncidentForm";
import { PointForm } from "./PointForm";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

const KIND_TONE: Readonly<Record<BehaviourKind, "success" | "warning">> = {
  positive: "success",
  negative: "warning",
};

/** Behaviour points (M62, `m62.behaviour.read` or `m62.behaviour.record`): append-only ledger. */
export function PointsTab({ ownOnly = false }: { readonly ownOnly?: boolean } = {}) {
  const t = useText();
  const [kind, setKind] = useState<BehaviourKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const pointsFilter = kind === "" ? {} : { kind };
  const paging = usePageState(JSON.stringify(pointsFilter));
  const points = useBehaviourPoints({ ...pointsFilter, ...pageOf(paging) });
  const awardPoint = useAwardBehaviourPoint();

  const options = [
    { value: "", label: t("m62.filter.allKinds") },
    ...BehaviourKindSchema.options.map((value) => ({
      value,
      label: t(`m62.point.kind.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">
          {ownOnly ? t("m62.point.ownHeading") : t("m62.tab.points")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <PointForm awardPoint={awardPoint} onNotice={setNotice} />
          {ownOnly && <IncidentForm variant="secondary" onNotice={setNotice} />}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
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
      <Pager state={paging} data={points.data} loading={points.isPlaceholderData} />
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
