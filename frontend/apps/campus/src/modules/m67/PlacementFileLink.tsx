import type { PlacementFileKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, usePlacementFileLink } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m67ErrorKey, useHasLearnerRole, useM67Permission } from "./actionError";

function placementLinkErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m67.action.offline";
  }
  if (error instanceof ApiRequestError && error.status === 403) {
    return "m67.file.linkExpired";
  }
  return m67ErrorKey(error);
}

export interface PlacementFileLinkProps {
  readonly fileId: string;
  readonly kind: PlacementFileKind;
  readonly onNotice?: (key: MessageKey) => void;
}

/**
 * Online-only M67 signed-link opener for a résumé or offer letter (D126 / D127). Rendered only for
 * a placement manager (`m67.placement.manage`) or a learner viewing their own rows
 * (`m67.application.submit` + active learner profile + no `m67.placement.manage`; deny by default).
 * Opens the signed URL immediately with `noopener,noreferrer` and never keeps it in state, cache,
 * DOM, title, URL, toast or log (V-2, V-7).
 */
export function PlacementFileLink({ fileId, kind, onNotice }: PlacementFileLinkProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const canSubmit = useM67Permission("m67.application.submit");
  const hasLearner = useHasLearnerRole();
  const link = usePlacementFileLink();
  const [localError, setLocalError] = useState<MessageKey | null>(null);

  const canOpen = canManage || (canSubmit && hasLearner && !canManage);
  if (!canOpen) return null;

  const labelKey: MessageKey =
    kind === "resume" ? "m67.file.openResume" : "m67.file.openOfferLetter";

  async function handleOpen() {
    if (!online || link.isPending) return;
    setLocalError(null);
    try {
      const { url } = await link.mutateAsync(fileId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      const key = placementLinkErrorKey(err);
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
        size="sm"
        className="min-h-11"
        loading={link.isPending}
        disabled={!online || link.isPending}
        onClick={() => void handleOpen()}
      >
        {t(labelKey)}
      </Button>
      {localError && (
        <span role="alert" className="text-body-sm text-danger-text">
          {t(localError)}
        </span>
      )}
    </span>
  );
}
