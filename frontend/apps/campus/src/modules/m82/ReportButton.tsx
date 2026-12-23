import { useText } from "@nexus/i18n";
import { useTrustReportLink } from "@nexus/services";
import { Button } from "@nexus/ui-core";

/** Opens a public report by a short-lived link that is never kept (D269). */
export function ReportButton({ id, name }: { readonly id: string; readonly name: string }) {
  const t = useText();
  const link = useTrustReportLink();
  const open = async () => {
    try {
      const { url } = await link.mutateAsync(id);
      window.open(url, "_blank", "noopener");
      link.reset();
    } catch {
      // The failed state below says so.
    }
  };
  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        className="min-h-11"
        aria-label={t("m82.cert.downloadOf", { name })}
        disabled={link.isPending}
        onClick={() => void open()}
      >
        {t("m82.cert.download")}
      </Button>
      {link.isError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t("m82.cert.downloadFailed")}
        </p>
      )}
    </div>
  );
}
