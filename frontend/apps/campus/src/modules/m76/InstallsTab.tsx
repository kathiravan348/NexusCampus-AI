import type {
  ExtensionInstall,
  ExtensionReview,
  ExtensionVersion,
  MarketplaceExtension,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useExtensionInstalls,
  useExtensionReviews,
  useExtensionVersions,
  useMarketplaceExtensions,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { AskedPermissions } from "./CatalogueTab";
import { InstallActions } from "./InstallActions";
import { card, MoreRows, useFormats } from "./shared";

const INSTALL = {
  requested: { key: "m76.installStatus.requested", tone: "info" },
  approved: { key: "m76.installStatus.approved", tone: "info" },
  installed: { key: "m76.installStatus.installed", tone: "success" },
  rejected: { key: "m76.installStatus.rejected", tone: "danger" },
  removed: { key: "m76.installStatus.removed", tone: "neutral" },
} as const satisfies Readonly<Record<ExtensionInstall["status"], object>>;

const REVIEW = {
  pending: { key: "m76.reviewStatus.pending", tone: "warning" },
  approved: { key: "m76.reviewStatus.approved", tone: "success" },
  rejected: { key: "m76.reviewStatus.rejected", tone: "danger" },
  changes_requested: { key: "m76.reviewStatus.changesRequested", tone: "warning" },
} as const satisfies Readonly<Record<ExtensionReview["status"], object>>;

const CHECKS = [
  ["signatureValid", "m76.check.signatureValid"],
  ["malwareScanClean", "m76.check.malwareScanClean"],
  ["permissionsJustified", "m76.check.permissionsJustified"],
  ["accessible", "m76.check.accessible"],
] as const satisfies readonly (readonly [keyof ExtensionReview["checks"], MessageKey])[];

/** This institution's own installs and requests (D242). Mounted only with an install or approve right. */
export function InstallsTab() {
  const t = useText();
  const installs = useExtensionInstalls();
  const extensions = useMarketplaceExtensions();
  const versions = useExtensionVersions();
  const reviews = useExtensionReviews();
  const waiting = [installs, extensions, versions, reviews].find((query) => !query.data);
  const rows = installs.data?.items ?? [];
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m76.tab.installs")}</h2>
      {waiting ? (
        <TimeQueryState query={waiting} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m76.install.empty")} />
      ) : (
        <>
          <ul aria-label={t("m76.tab.installs")} className="space-y-3">
            {rows.map((row) => (
              <InstallCard
                key={row.id}
                install={row}
                extension={extensions.data?.items.find((item) => item.id === row.extensionId)}
                version={versions.data?.items.find((item) => item.id === row.versionId)}
                review={reviews.data?.items.find((item) => item.versionId === row.versionId)}
              />
            ))}
          </ul>
          {installs.data && <MoreRows page={installs.data} />}
        </>
      )}
    </section>
  );
}

function InstallCard({
  install,
  extension,
  version,
  review,
}: {
  readonly install: ExtensionInstall;
  readonly extension: MarketplaceExtension | undefined;
  readonly version: ExtensionVersion | undefined;
  readonly review: ExtensionReview | undefined;
}) {
  const t = useText();
  const { time } = useFormats();
  const status = INSTALL[install.status];
  const name = extension?.name ?? t("m76.install.unknown");
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">
          {name} {version?.version}
        </h3>
        <Badge tone={status.tone}>{t(status.key)}</Badge>
        {extension && extension.status !== "listed" && (
          <Badge tone="warning">{t("m76.extension.notOffered")}</Badge>
        )}
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m76.install.requestedAt", { time: time(install.createdAt) })}
      </p>
      {install.installedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m76.install.installedAt", { time: time(install.installedAt) })}
        </p>
      )}
      {install.removedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m76.install.removedAt", { time: time(install.removedAt) })}
        </p>
      )}
      {install.rejectionReason !== null && <p>{install.rejectionReason}</p>}
      {version && <AskedPermissions version={version} />}
      {(install.status === "installed" || install.status === "approved") && (
        <p>
          {t("m76.install.granted")}{" "}
          {install.grantedPermissions.length === 0 ? (
            t("m76.install.grantedNone")
          ) : (
            <code>{install.grantedPermissions.join(" · ")}</code>
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{t("m76.review.title")}</h4>
        <Badge tone={REVIEW[review?.status ?? "pending"].tone}>
          {t(REVIEW[review?.status ?? "pending"].key)}
        </Badge>
      </div>
      {review && review.status !== "pending" && (
        <ul className="space-y-1">
          {CHECKS.map(([check, key]) => (
            <li key={check} className="flex items-start gap-2">
              <Badge tone={review.checks[check] ? "success" : "danger"}>
                {t(review.checks[check] ? "m76.check.passed" : "m76.check.failed")}
              </Badge>
              <span className="min-w-0">{t(key)}</span>
            </li>
          ))}
        </ul>
      )}
      {review?.notes && <p>{review.notes}</p>}
      <InstallActions row={install} name={name} version={version} />
    </li>
  );
}
