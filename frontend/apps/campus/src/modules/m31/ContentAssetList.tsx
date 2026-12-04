import type { ContentAsset, ContentAssetKind } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useContentAssetFileLink } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import {
  Captions,
  FileText,
  Headphones,
  Image,
  Package,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";

const ASSET_KIND_ICONS: Readonly<Record<ContentAssetKind, LucideIcon>> = {
  image: Image,
  video: Video,
  audio: Headphones,
  document: FileText,
  package: Package,
  captions: Captions,
};

function formatFileSize(bytes: number, locale: string, t: ReturnType<typeof useText>): string {
  if (bytes < 1024) {
    return t("m31.size.bytes", { value: formatNumber(bytes, locale) });
  }
  if (bytes < 1024 * 1024) {
    return t("m31.size.kb", {
      value: formatNumber(bytes / 1024, locale, { maximumFractionDigits: 1 }),
    });
  }
  return t("m31.size.mb", {
    value: formatNumber(bytes / (1024 * 1024), locale, { maximumFractionDigits: 1 }),
  });
}

export function ContentAssetList({ assets }: { readonly assets: readonly ContentAsset[] }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const listId = useId();
  const link = useContentAssetFileLink();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; key: MessageKey } | null>(null);

  async function openFile(id: string) {
    if (pendingId !== null) return;
    setPendingId(id);
    setFailure(null);
    try {
      const { url } = await link.mutateAsync(id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setFailure({
        id,
        key:
          error instanceof ApiRequestError && error.status === 404
            ? "m31.file.unavailable"
            : "common.error",
      });
    } finally {
      link.reset();
      setPendingId(null);
    }
  }

  if (assets.length === 0) {
    return <p className="text-body-sm text-text-muted">{t("m31.assets.empty")}</p>;
  }

  return (
    <ul className="space-y-2">
      {assets.map((asset) => {
        const AssetIcon = ASSET_KIND_ICONS[asset.kind];
        const nameId = `${listId}-${asset.id}`;
        return (
          <li
            key={asset.id}
            className="space-y-2 rounded-md border border-border-default bg-bg-raised px-3 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span id={nameId} className="break-all text-body-sm font-medium text-text-primary">
                  {asset.fileName}
                </span>
                <Badge tone="neutral">
                  <AssetIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{t(`m31.assetKind.${asset.kind}`)}</span>
                </Badge>
              </div>
              <span className="text-body-sm text-text-secondary">
                {formatFileSize(asset.sizeBytes, safeLocale, t)}
              </span>
              <Button
                variant="secondary"
                size="sm"
                aria-describedby={nameId}
                loading={pendingId === asset.id}
                disabled={pendingId !== null}
                onClick={() => void openFile(asset.id)}
              >
                {t("m31.file.open")}
              </Button>
            </div>
            {failure?.id === asset.id && (
              <p role="alert" className="text-body-sm text-danger-text">
                {t(failure.key)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
