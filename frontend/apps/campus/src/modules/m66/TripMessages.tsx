import type { Trip } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useTripMessages } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM66Permission } from "./actionError";

/** Completed counts of the viewer's own children, with the time of the count (NEX-837). */
export function TripMessages({ trip }: { readonly trip: Trip }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const isFamily = useM66Permission("m66.consent.give");
  const messages = useTripMessages(trip.id, isFamily);
  if (!isFamily) return null;
  if (!messages.data) return <TimeQueryState query={messages} />;
  const { items } = messages.data;

  return (
    <section aria-label={t("m66.messages.heading")} className="space-y-2">
      <h4 className="font-medium text-text-primary">{t("m66.messages.heading")}</h4>
      {items.length === 0 ? (
        <p className="text-text-secondary">{t("m66.messages.empty")}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((row) => (
            <li
              key={row.id}
              className="flex min-w-0 flex-wrap justify-between gap-2 rounded-md border border-border-default p-2"
            >
              <span className="text-text-primary">
                {t(`m66.messages.kind.${row.kind}`, { name: row.name })}
              </span>
              <span className="text-text-secondary">
                {t("m66.messages.countedAt", {
                  time: formatDateTime(row.countedAt, { locale: safeLocale, timeZone }),
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
