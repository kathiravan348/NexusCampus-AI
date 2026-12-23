import type { VisitorBadge, VisitorPass } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useVisitorBadge } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { ActionModal, FormStatus, m60ErrorKey } from "./PassesTab";

/** Shows and prints the badge of a visitor who is on site (D280). Opening it is an audited read. */
export function PassBadge({ pass }: { readonly pass: VisitorPass }) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const badge = useVisitorBadge();

  if (pass.status !== "checked_in") return null;

  function handleOpen(next: boolean) {
    setOpen(next);
    badge.reset();
    if (next) badge.mutate({ passId: pass.id, photo: pass.photoFileId !== null });
  }

  return (
    <ActionModal
      open={open}
      onOpenChange={handleOpen}
      disabled={!online}
      label={t("m60.badge.open")}
      title={t("m60.badge.title")}
      description={t("m60.badge.description")}
    >
      <div className="space-y-4">
        {badge.isPending && <p role="status">{t("m60.badge.loading")}</p>}
        <FormStatus online={online} error={badge.isError ? m60ErrorKey(badge.error) : null} />
        {badge.data && (
          <>
            <BadgeCard badge={badge.data.badge} photoUrl={badge.data.photoUrl} />
            <Button variant="primary" className="min-h-11" onClick={() => window.print()}>
              {t("m60.badge.open")}
            </Button>
          </>
        )}
      </div>
    </ActionModal>
  );
}

/** Always in light colours, as it goes on paper. `data-print-area` is the only part that prints (`styles.css`). */
function BadgeCard({
  badge,
  photoUrl,
}: {
  readonly badge: VisitorBadge;
  readonly photoUrl: string | null;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const time = formatDateTime(badge.validUntil, {
    locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
    timeZone,
  });
  return (
    <section
      data-print-area
      data-theme="light"
      aria-label={t("m60.badge.title")}
      className="mx-auto w-full max-w-xs space-y-2 break-words rounded-lg border border-border-strong bg-bg-surface p-4 text-center text-text-primary"
    >
      <p className="text-body-sm">{badge.institutionName}</p>
      <p className="text-body-sm text-text-secondary">{badge.campusName}</p>
      <p className="text-section-title font-semibold">{t("m60.badge.visitor")}</p>
      {photoUrl !== null && (
        <img
          src={photoUrl}
          alt={t("m60.photo.alt", { name: badge.visitorName })}
          className="mx-auto h-32 w-32 rounded-md border border-border-default object-cover"
        />
      )}
      <p className="text-card-title font-semibold">{badge.visitorName}</p>
      {badge.organisation && <p>{badge.organisation}</p>}
      <p>{t(`m60.pass.kind.${camel(badge.kind)}`)}</p>
      {badge.hostName && <p>{t("m60.badge.host", { name: badge.hostName })}</p>}
      {badge.badgeNumber && (
        <p className="font-semibold">{t("m60.pass.badge", { badge: badge.badgeNumber })}</p>
      )}
      <p className="text-body-sm">{t("m60.badge.validUntil", { time })}</p>
    </section>
  );
}
