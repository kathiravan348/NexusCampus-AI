import type { MobileAppSigningKeyRef } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMobileAppSigningKeys } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReplaceKey } from "./ReplaceKey";
import { card, MoreRows, PLATFORM_KEY, useFormats } from "./shared";

const KEY = {
  active: { key: "m77.keyStatus.active", tone: "success" },
  rotated: { key: "m77.keyStatus.rotated", tone: "neutral" },
  revoked: { key: "m77.keyStatus.revoked", tone: "danger" },
} as const satisfies Readonly<Record<MobileAppSigningKeyRef["status"], object>>;

/** Which key signs which app: references only, never the key (D244). Mounted only with a manage or submit right. */
export function SigningKeysTab() {
  const t = useText();
  const { time } = useFormats();
  const query = useMobileAppSigningKeys();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m77.tab.keys")}</h2>
      <p className="text-text-secondary">{t("m77.key.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m77.key.empty")} />
      ) : (
        <>
          <ul aria-label={t("m77.tab.keys")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(PLATFORM_KEY[row.platform])}
                  </h3>
                  <Badge tone={KEY[row.status].tone}>{t(KEY[row.status].key)}</Badge>
                </div>
                <p>
                  {t("m77.key.fingerprint")}{" "}
                  <code className="break-all">{row.fingerprintSha256}</code>
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m77.key.created", { time: time(row.createdAt) })}
                </p>
                {row.rotatedAt !== null && (
                  <p className="text-body-sm text-text-secondary">
                    {t("m77.key.ended", { time: time(row.rotatedAt) })}
                  </p>
                )}
                <ReplaceKey row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
