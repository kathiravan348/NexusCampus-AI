import type { Trust } from "@nexus/contracts";
import { formatDate, useText } from "@nexus/i18n";
import { useCertifications } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReportButton } from "./ReportButton";
import { card, todayUtc, type TrustFormat } from "./shared";

const STATUS = {
  planned: { key: "m82.certStatus.planned", tone: "neutral" },
  in_progress: { key: "m82.certStatus.inProgress", tone: "info" },
  certified: { key: "m82.certStatus.certified", tone: "success" },
  expired: { key: "m82.certStatus.expired", tone: "warning" },
} as const satisfies Readonly<Record<Trust.Certification["status"], object>>;

/** A certificate past its end date is expired, even when its record was not updated. */
const stateOf = (row: Trust.Certification) =>
  row.status === "certified" && row.validUntil !== null && row.validUntil < todayUtc()
    ? "expired"
    : row.status;

/** Certificates and their real state. A report's file id is never shown (D240). */
export function CertificationsSection({ format }: { readonly format: TrustFormat }) {
  const t = useText();
  const { locale } = format;
  const query = useCertifications();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m82.tab.certifications")}</h2>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m82.cert.empty")} />
      ) : (
        <ul aria-label={t("m82.tab.certifications")} className="grid gap-3 md:grid-cols-2">
          {rows.map((row) => {
            const status = STATUS[stateOf(row)];
            return (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{row.name}</h3>
                  <Badge tone={status.tone}>{t(status.key)}</Badge>
                </div>
                {row.validFrom !== null && row.validUntil !== null && (
                  <>
                    <p>{t("m82.cert.issuer", { issuer: row.issuer })}</p>
                    <p className="text-body-sm text-text-secondary">
                      {t("m82.cert.valid", {
                        from: formatDate(row.validFrom, { locale }),
                        to: formatDate(row.validUntil, { locale }),
                      })}
                    </p>
                  </>
                )}
                {row.reportAccess !== "none" && (
                  <p className="text-body-sm text-text-secondary">
                    {t(row.reportAccess === "nda" ? "m82.cert.reportNda" : "m82.cert.reportPublic")}
                  </p>
                )}
                {row.reportAccess === "public" && stateOf(row) === "certified" && (
                  <ReportButton id={row.id} name={row.name} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
