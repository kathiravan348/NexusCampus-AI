import type { RoleProfile, RoleProfileKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useHiddenCredentials, useShareCredential } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";

function todayIn(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Whether the viewer holds an effective active role profile of `kind` in this tenant (D103). */
export function hasActiveProfile(
  profiles: readonly RoleProfile[],
  tenantId: string,
  kind: RoleProfileKind,
  timeZone: string,
): boolean {
  const today = todayIn(timeZone);
  return profiles.some(
    (profile) =>
      profile.tenantId === tenantId &&
      profile.kind === kind &&
      profile.status === "active" &&
      profile.effectiveFrom <= today &&
      (profile.effectiveTo === null || profile.effectiveTo >= today),
  );
}

/** Maps an M45 write error to a fixed message key; never echoes server text or user input (V-7). */
export function m45ErrorKey(error: unknown, conflict: MessageKey): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m45.action.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 403) return "m45.action.forbidden";
    if (error.status === 404) return "m45.action.notFound";
    if (error.status === 422 || error.status === 400) return "m45.action.invalid";
  }
  return "m45.action.failed";
}

export interface ShareToggleProps {
  readonly credentialId: string;
  readonly describedBy?: string;
}

/**
 * Learner control to hide one of their own credentials from the family view or show it again (NEX-317, D111).
 * Online only; announces the pressed state via `aria-pressed`.
 */
export function ShareToggle({ credentialId, describedBy }: ShareToggleProps) {
  const t = useText();
  const online = useOnline();
  const hiddenQuery = useHiddenCredentials();
  const share = useShareCredential();
  const [error, setError] = useState<MessageKey | null>(null);

  const hidden = hiddenQuery.data?.credentialIds.includes(credentialId) ?? false;
  const ready = Boolean(hiddenQuery.data) && !hiddenQuery.isError;

  async function toggle() {
    if (!online || !ready || share.isPending) return;
    setError(null);
    try {
      await share.mutateAsync({ credentialId, input: { shared: hidden } });
    } catch (err) {
      setError(m45ErrorKey(err, "m45.action.failed"));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          className="min-h-11"
          aria-pressed={hidden}
          disabled={!online || !ready || share.isPending}
          onClick={() => void toggle()}
          {...(describedBy ? { "aria-describedby": describedBy } : {})}
        >
          {share.isPending
            ? t("m45.action.saving")
            : t(hidden ? "m45.share.show" : "m45.share.hide")}
        </Button>
        {hidden && <Badge tone="neutral">{t("m45.share.hiddenBadge")}</Badge>}
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m45.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
