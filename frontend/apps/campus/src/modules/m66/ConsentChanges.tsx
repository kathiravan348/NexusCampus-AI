import type { Trip, TripVersion } from "@nexus/contracts";
import { formatDateTime, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useTripConsents,
  useTripReadiness,
  useTripVersions,
} from "@nexus/services";
import { Badge } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";

/**
 * The plan the family last decided on beside the new one (NEX-837): dates, place, stops and cost.
 * `loaded` tells the form when the family can decide.
 */
export function useConsentChanges(trip: Trip, learnerId: string) {
  const changed = trip.currentVersion > 1;
  const versions = useTripVersions({ tripId: trip.id });
  const consents = useTripConsents({ tripId: trip.id, learnerId });
  const rows = versions.data?.items ?? [];
  // A family that skipped a version compares with the plan it last answered, not with one it never saw.
  const answered = (consents.data?.items ?? [])
    .map((c) => c.tripVersion)
    .filter((v) => v < trip.currentVersion);
  const oldNumber = answered.length > 0 ? Math.max(...answered) : trip.currentVersion - 1;
  const before = rows.find((v) => v.version === oldNumber);
  const now = rows.find((v) => v.version === trip.currentVersion);
  const query = versions.data ? consents : versions;
  const loaded =
    !changed || (consents.data !== undefined && before !== undefined && now !== undefined);
  return { changed, loaded, before, now, query };
}

export function ConsentChanges({
  before,
  now,
}: {
  readonly before: TripVersion;
  readonly now: TripVersion;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const cost = (v: TripVersion) =>
    v.costPerLearner === 0
      ? t("m66.version.free")
      : formatMoney(v.costPerLearner, v.currency, safeLocale);
  const stops = (v: TripVersion) => v.itinerary.map((s) => `${time(s.at)}: ${s.place}`);
  const rows = [
    { key: "m66.consentChanges.leaves", values: [[time(before.departsAt)], [time(now.departsAt)]] },
    {
      key: "m66.consentChanges.returns",
      values: [[time(before.returnsAt)], [time(now.returnsAt)]],
    },
    { key: "m66.consentChanges.place", values: [[before.destination], [now.destination]] },
    { key: "m66.consentChanges.stops", values: [stops(before), stops(now)] },
    { key: "m66.consentChanges.cost", values: [[cost(before)], [cost(now)]] },
  ] as const;

  return (
    <div className="space-y-1.5">
      <p className="text-body-sm text-text-secondary">{t("m66.consentChanges.intro")}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-start text-body-sm">
          <caption className="sr-only">{t("m66.consentChanges.heading")}</caption>
          <thead>
            <tr>
              <th scope="col" className="p-1.5 text-start font-medium">
                {t("m66.consentChanges.detail")}
              </th>
              <th scope="col" className="p-1.5 text-start font-medium">
                {t("m66.consentChanges.before")}
              </th>
              <th scope="col" className="p-1.5 text-start font-medium">
                {t("m66.consentChanges.now")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, values }) => {
              const differs = values[0].join("\n") !== values[1].join("\n");
              return (
                <tr key={key} className="border-t border-border-default align-top">
                  <th scope="row" className="p-1.5 text-start font-medium">
                    {t(key)}{" "}
                    {differs && <Badge tone="warning">{t("m66.consentChanges.changed")}</Badge>}
                  </th>
                  {values.map((lines, side) => (
                    <td key={side} className="break-words p-1.5 text-text-secondary">
                      {lines.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Who has not agreed, version by version (managers and trip staff; the server refuses everyone else). */
export function MissingConsents({ trip }: { readonly trip: Trip }) {
  const t = useText();
  const readiness = useTripReadiness(trip.id);
  // Staff who see this trip only as a parent do not get the list.
  if (readiness.error instanceof ApiRequestError && readiness.error.status === 404) return null;
  if (!readiness.data) return <TimeQueryState query={readiness} />;
  return (
    <section aria-label={t("m66.missingConsents.heading")} className="space-y-1.5">
      <h3 className="font-medium text-text-primary">{t("m66.missingConsents.heading")}</h3>
      <ul className="space-y-1.5">
        {readiness.data.consentVersions.map((v) => (
          <li
            key={v.version}
            className="min-w-0 space-y-1 rounded-md border border-border-default p-2 text-body-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={v.version === trip.currentVersion ? "info" : "neutral"}>
                {t("m66.trip.version", { version: v.version })}
              </Badge>
              <span className="text-text-secondary">
                {t("m66.missingConsents.given", { count: v.givenCount })}
              </span>
            </div>
            {v.waiting.length > 0 && (
              <ul className="space-y-0.5">
                {v.waiting.map((p) => (
                  <li key={p.learnerId} className="flex flex-wrap items-center gap-2">
                    <span>{p.name}</span>
                    <Badge tone={p.state === "refused" ? "danger" : "warning"}>
                      {t(`m66.missingConsents.state.${p.state}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
