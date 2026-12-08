import type { Payslip } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { usePayslipFileLink } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m48ErrorKey, useM48Permission } from "./actionError";

export interface PayslipFileButtonProps {
  readonly slip: Pick<Payslip, "id" | "file" | "publishedAt">;
  readonly isOwn?: boolean;
}

/**
 * Fetches a short-lived signed payslip PDF link and opens it in a new tab.
 * Never keeps the link in component state, the URL bar or logs (D126, D165, V-7).
 */
export function PayslipFileButton({ slip, isOwn = false }: PayslipFileButtonProps) {
  const t = useText();
  const online = useOnline();
  const canReadPayroll = useM48Permission("m48.payroll.read");
  const canReadPayslip = useM48Permission("m48.payslip.read");
  const fileLink = usePayslipFileLink();
  const [error, setError] = useState<MessageKey | null>(null);

  const allowed = canReadPayroll || (canReadPayslip && isOwn && slip.publishedAt !== null);
  if (slip.file === null || !allowed) return null;

  async function handleOpen() {
    if (!online) {
      setError("m48.action.offline");
      return;
    }
    setError(null);
    try {
      const link = await fileLink.mutateAsync(slip.id);
      window.open(link.url, "_blank", "noopener");
      fileLink.reset();
    } catch (err) {
      setError(m48ErrorKey(err, "m48.action.failed"));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <Button
        variant="secondary"
        className="min-h-11"
        disabled={!online || fileLink.isPending}
        onClick={() => void handleOpen()}
      >
        {fileLink.isPending ? t("m48.payslip.openingPdf") : t("m48.payslip.openPdf")}
      </Button>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
