import type { CatalogueAdoption, SharedCatalogueItem } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAdoptCatalogueItem, useSetCatalogueItemStatus, useTenant } from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Publish, retire and hand out one shared item (D259). Mounted only with `m73.catalogue.manage`. */
export function CatalogueActions({
  item,
  adoptions,
}: {
  readonly item: SharedCatalogueItem;
  readonly adoptions: readonly CatalogueAdoption[];
}) {
  const t = useText();
  const action = useOnlineAction();
  const setStatus = useSetCatalogueItemStatus();
  const adopt = useAdoptCatalogueItem();
  const tenant = useTenant();
  const [mode, setMode] = useState<CatalogueAdoption["mode"]>("inherit");
  const [chosen, setChosen] = useState("");

  const free = (tenant.data?.institutions ?? []).filter(
    (row) => !adoptions.some((used) => used.institutionId === row.id),
  );
  const institutionId = free.some((row) => row.id === chosen) ? chosen : (free[0]?.id ?? "");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {item.status === "draft" && (
          <ConfirmButton
            action={action}
            label={t("m73.catalogue.publish")}
            title={t("m73.catalogue.publishTitle", { name: item.name })}
            description={t("m73.catalogue.publishBody")}
            onConfirm={() =>
              action.run(
                () => setStatus.mutateAsync({ id: item.id, input: { status: "published" } }),
                "m73.catalogue.published",
              )
            }
          />
        )}
        {item.status === "published" && free.length > 0 && (
          <ConfirmButton
            action={action}
            label={t("m73.catalogue.use")}
            title={t("m73.catalogue.useTitle", { name: item.name })}
            description={t("m73.catalogue.useBody")}
            onConfirm={() =>
              action.run(
                () => adopt.mutateAsync({ itemId: item.id, institutionId, mode }),
                "m73.catalogue.used",
              )
            }
          >
            <div className="space-y-3">
              <Select
                label={t("m73.catalogue.institution")}
                options={free.map((row) => ({ value: row.id, label: row.name }))}
                value={institutionId}
                onChange={(event) => setChosen(event.target.value)}
              />
              <Select
                label={t("m73.catalogue.how")}
                options={[
                  { value: "inherit", label: t("m73.catalogue.howInherit") },
                  { value: "copy", label: t("m73.catalogue.howCopy") },
                ]}
                value={mode}
                onChange={(event) => setMode(event.target.value === "copy" ? "copy" : "inherit")}
              />
            </div>
          </ConfirmButton>
        )}
        {item.status === "published" && (
          <ConfirmButton
            danger
            action={action}
            label={t("m73.catalogue.retire")}
            title={t("m73.catalogue.retireTitle", { name: item.name })}
            description={t("m73.catalogue.retireBody")}
            onConfirm={() =>
              action.run(
                () => setStatus.mutateAsync({ id: item.id, input: { status: "retired" } }),
                "m73.catalogue.retired",
              )
            }
          />
        )}
      </div>
      <ActionResult action={action} />
    </div>
  );
}
