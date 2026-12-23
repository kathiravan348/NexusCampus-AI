import { getDirection, useText } from "@nexus/i18n";
import { useMobileAppListings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { EditListing } from "./EditListing";
import { card, MoreRows, PLATFORM_KEY, useFormats, useLanguageName } from "./shared";

/** What people read in the app store, in its own language. Addresses are shown as text. */
export function ListingsTab() {
  const t = useText();
  const { time, number } = useFormats();
  const languageName = useLanguageName();
  const query = useMobileAppListings();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m77.tab.listings")}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m77.listing.empty")} />
      ) : (
        <>
          <ul aria-label={t("m77.tab.listings")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 lang={row.locale} className="font-semibold text-text-primary">
                    {row.title}
                  </h3>
                  <Badge>{t(PLATFORM_KEY[row.platform])}</Badge>
                  <Badge>{languageName(row.locale)}</Badge>
                </div>
                <div lang={row.locale} dir={getDirection(row.locale)} className="space-y-1">
                  <p>{row.shortDescription}</p>
                  <p className="whitespace-pre-wrap text-text-secondary">{row.description}</p>
                </div>
                <p className="break-all text-body-sm">
                  {t("m77.listing.privacy", { address: row.privacyPolicyUrl })}
                </p>
                <p className="break-all text-body-sm">
                  {t("m77.listing.support", { address: row.supportUrl })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m77.listing.shots", {
                    shots: number(row.screenshotFileIds.length),
                    time: time(row.updatedAt),
                  })}
                </p>
                <EditListing row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
