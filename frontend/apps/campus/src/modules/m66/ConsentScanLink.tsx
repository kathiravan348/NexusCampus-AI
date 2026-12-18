import type { TripConsent } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useTripConsentFileLink } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey, useM66Permission } from "./actionError";

function openScanErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m66.action.offline";
  }
  if (
    error instanceof ApiRequestError &&
    error.status === 403 &&
    error.error.code !== "forbidden"
  ) {
    return "m66.consent.paper.linkExpired";
  }
  return m66ErrorKey(error);
}

/**
 * Online-only M66 paper-scan consent opener (D126 / D127).
 * Rendered only with `m66.trips.manage` (deny by default) on `paper_scan` rows with a `paperFileId`.
 * Opens the signed URL immediately with `noopener,noreferrer`; never stores, displays or logs the URL,
 * file id, file name, sha256 or names (V-2, V-7).
 */
export function ConsentScanLink({ consent }: { readonly consent: TripConsent }) {
  const t = useText();
  const canManage = useM66Permission("m66.trips.manage");
  const online = useOnline();
  const fileLink = useTripConsentFileLink();
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || consent.signatureMethod !== "paper_scan" || consent.paperFileId === null) {
    return null;
  }

  const fileId = consent.paperFileId;

  async function handleOpen() {
    if (!online || fileLink.isPending) return;
    setError(null);
    try {
      const { url } = await fileLink.mutateAsync(fileId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(openScanErrorKey(err));
    } finally {
      fileLink.reset();
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        loading={fileLink.isPending}
        disabled={!online || fileLink.isPending}
        onClick={() => void handleOpen()}
      >
        {t("m66.consent.paper.openScan")}
      </Button>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m66.action.offline")}</span>
      )}
      {error && (
        <span role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </span>
      )}
    </span>
  );
}
