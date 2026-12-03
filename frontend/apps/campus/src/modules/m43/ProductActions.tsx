import type { StoreProduct } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useArchiveProduct, usePublishProduct } from "@nexus/services";
import { CirculationActionButton } from "../m39/CirculationActionButton";

/**
 * Publish a draft product or archive a published one (NEX-310, D110). Publishing is the human action that releases
 * AI-drafted page copy (A-4), so the confirm says so; the server records who published it.
 */
export function ProductActions({ product }: { product: StoreProduct }) {
  const t = useText();
  const publish = usePublishProduct();
  const archive = useArchiveProduct();
  if (product.status === "draft")
    return (
      <CirculationActionButton
        label={t("m43.product.publish")}
        confirm={t(
          product.copySource === "ai_draft"
            ? "m43.product.publishConfirmAi"
            : "m43.product.publishConfirm",
        )}
        conflict="m43.product.conflict"
        run={() => publish.mutateAsync({ productId: product.id })}
      />
    );
  if (product.status === "published")
    return (
      <CirculationActionButton
        label={t("m43.product.archive")}
        confirm={t("m43.product.archiveConfirm")}
        conflict="m43.product.conflict"
        run={() => archive.mutateAsync({ productId: product.id })}
      />
    );
  return null;
}
