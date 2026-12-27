import type { House, HousePoint } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useHousePoints, useHouses } from "@nexus/services";
import { Badge, EmptyState, Switch } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM64Permission } from "./actionError";
import { card } from "./EventsTab";
import { HousePointDialog } from "./HousePointDialog";

/**
 * House standings and append-only points log (M64, `m64.events.read`).
 * Negative corrections are shown as their own rows, never merged; learner names show only when `learnerId` is set.
 */
export function HousesTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const canAward = useM64Permission("m64.housepoints.award");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const houses = useHouses(canManage && includeInactive ? {} : { active: true });
  const paging = usePageState();
  const points = useHousePoints(pageOf(paging));

  const houseById = useMemo(
    () => new Map((houses.data?.items ?? []).map((h) => [h.id, h])),
    [houses.data],
  );

  const standings = useMemo(() => {
    if (!houses.data) return null;
    const totals = new Map<string, number>();
    for (const point of points.data?.items ?? []) {
      totals.set(point.houseId, (totals.get(point.houseId) ?? 0) + point.points);
    }
    return [...houses.data.items]
      .map((house) => ({ house, total: totals.get(house.id) ?? 0 }))
      .sort((a, b) => b.total - a.total || a.house.name.localeCompare(b.house.name));
  }, [houses.data, points.data]);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-section-title font-semibold">{t("m64.houses.standings")}</h2>
          <div className="flex flex-wrap items-center gap-3">
            {canManage && (
              <div className="flex min-h-11 items-center">
                <Switch
                  label={t("m64.filter.includeInactive")}
                  checked={includeInactive}
                  onCheckedChange={setIncludeInactive}
                />
              </div>
            )}
            <HousePointDialog houses={houses.data?.items ?? []} onNotice={setNotice} />
            {!online && (canManage || canAward) && (
              <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
            )}
          </div>
        </div>
        {notice && (
          <p role="status" className="text-body-sm text-success-text">
            {t(notice)}
          </p>
        )}
        {!standings ? (
          <TimeQueryState query={houses} />
        ) : standings.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ol aria-label={t("m64.houses.standings")} className="space-y-2">
            {standings.map(({ house, total }) => (
              <HouseStandingRow key={house.id} house={house} total={total} canManage={canManage} />
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m64.houses.latestPoints")}</h2>
        {!points.data ? (
          <TimeQueryState query={points} />
        ) : points.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m64.houses.latestPoints")} className="space-y-2">
            {points.data.items.map((point) => (
              <HousePointRow
                key={point.id}
                point={point}
                house={houseById.get(point.houseId)}
                houses={houses.data?.items ?? []}
                onNotice={setNotice}
              />
            ))}
          </ul>
        )}
        <Pager state={paging} data={points.data} loading={points.isPlaceholderData} />
      </section>
    </div>
  );
}

function HouseSwatch({ colour }: { readonly colour: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 shrink-0 rounded-full border border-border-default"
      style={{ backgroundColor: colour }}
    />
  );
}

function HouseStandingRow({
  house,
  total,
  canManage,
}: {
  readonly house: House;
  readonly total: number;
  readonly canManage: boolean;
}) {
  const t = useText();

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <HouseSwatch colour={house.colour} />
          <h3 className="font-semibold text-text-primary">{house.name}</h3>
          {canManage && !house.active && <Badge tone="warning">{t("m64.badge.inactive")}</Badge>}
        </div>
        <span className="text-body-sm font-medium text-text-primary">
          {t("m64.houses.totalPoints", { count: total })}
        </span>
      </div>
    </li>
  );
}

function HousePointRow({
  point,
  house,
  houses,
  onNotice,
}: {
  readonly point: HousePoint;
  readonly house: House | undefined;
  readonly houses: readonly House[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const signed = point.points > 0 ? `+${point.points}` : String(point.points);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {house && <HouseSwatch colour={house.colour} />}
          <span className="font-semibold text-text-primary">
            {house?.name ?? t("m64.houses.unknown")}
          </span>
          <Badge tone={point.points > 0 ? "success" : "warning"}>{signed}</Badge>
        </div>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(point.at, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <p className="text-body-sm text-text-primary">{point.reason}</p>
      {point.learnerId !== null && <PointLearner learnerId={point.learnerId} />}
      <div className="pt-1">
        <HousePointDialog houses={houses} correctionOf={point} onNotice={onNotice} />
      </div>
    </li>
  );
}

function PointLearner({ learnerId }: { readonly learnerId: string }) {
  const learnerName = usePatientName("learner", learnerId);
  return <p className="text-body-sm text-text-secondary">{learnerName}</p>;
}
