import type { HealthFilePurpose } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useHealthFileLink } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m61FileOpenErrorKey, useM61AnyPermission } from "./actionError";

const OPEN_PERMISSIONS = ["m61.health.read", "m61.health.record"] as const;

export interface HealthFileOpenProps {
  readonly fileId: string;
  readonly purpose: HealthFilePurpose;
  readonly onNotice?: (key: MessageKey) => void;
}

/**
 * Online-only M61 signed-link opener (D126 / D127). Rendered only with `m61.health.read` or
 * `m61.health.record` (deny by default). The signed URL is opened once in a new tab with
 * `noopener,noreferrer` and is never kept in state, rendered, logged or put in a toast (V-2, V-7).
 */
export function HealthFileOpen({ fileId, purpose, onNotice }: HealthFileOpenProps) {
  const t = useText();
  const canOpen = useM61AnyPermission(OPEN_PERMISSIONS);
  const online = useOnline();
  const link = useHealthFileLink();
  const [localError, setLocalError] = useState<MessageKey | null>(null);

  if (!canOpen) return null;

  const labelKey: MessageKey =
    purpose === "allergy_plan" ? "m61.file.openPlan" : "m61.file.openEvidence";

  async function handleOpen() {
    if (!online || link.isPending) return;
    setLocalError(null);
    try {
      const { url } = await link.mutateAsync(fileId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      const key = m61FileOpenErrorKey(err);
      if (onNotice) onNotice(key);
      else setLocalError(key);
    } finally {
      link.reset();
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        loading={link.isPending}
        disabled={!online || link.isPending}
        onClick={() => void handleOpen()}
      >
        {t(labelKey)}
      </Button>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m61.action.offline")}</span>
      )}
      {localError && (
        <span role="alert" className="text-body-sm text-danger-text">
          {t(localError)}
        </span>
      )}
    </span>
  );
}
