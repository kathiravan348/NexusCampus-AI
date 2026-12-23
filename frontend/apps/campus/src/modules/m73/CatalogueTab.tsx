import {
  SharedCatalogueKindSchema,
  type CatalogueAdoption,
  type SharedCatalogueItem,
  type SharedCatalogueKind,
} from "@nexus/contracts";
import { formatDate, formatNumber, useText } from "@nexus/i18n";
import { useCatalogueAdoptions, useGroupCatalogueItems } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { CatalogueActions } from "./CatalogueActions";
import { card, ITEM_STATUS, MoreRows, useFormatLocale, useGroupNames } from "./shared";

const KIND_KEY = {
  fee_heads: "m73.kind.feeHeads",
  grading_schemes: "m73.kind.gradingSchemes",
  curriculum: "m73.kind.curriculum",
  content: "m73.kind.content",
  policies: "m73.kind.policies",
  message_templates: "m73.kind.messageTemplates",
  store_items: "m73.kind.storeItems",
} as const satisfies Readonly<Record<SharedCatalogueKind, string>>;

/** Items the group shares and which institutions use them. Drafts arrive only for catalogue managers. */
export function CatalogueTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const [kind, setKind] = useState<SharedCatalogueKind | "">("");
  const items = useGroupCatalogueItems(kind === "" ? {} : { kind });
  const adoptions = useCatalogueAdoptions();
  const rows = items.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m73.tab.catalogue")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m73.catalogue.kind")}
          options={[
            { value: "", label: t("m73.catalogue.allKinds") },
            ...SharedCatalogueKindSchema.options.map((value) => ({
              value,
              label: t(KIND_KEY[value]),
            })),
          ]}
          value={kind}
          onChange={(event) => setKind(event.target.value as SharedCatalogueKind | "")}
        />
      </div>
      {!rows ? (
        <TimeQueryState query={items} />
      ) : !adoptions.data ? (
        <TimeQueryState query={adoptions} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m73.catalogue.empty")} />
      ) : (
        <>
          <ul aria-label={t("m73.tab.catalogue")} className="space-y-3">
            {rows.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                canManage={canManage}
                adoptions={adoptions.data.items.filter((row) => row.itemId === item.id)}
              />
            ))}
          </ul>
          {items.data && <MoreRows page={items.data} />}
          <MoreRows page={adoptions.data} />
        </>
      )}
    </section>
  );
}

function ItemCard({
  item,
  canManage,
  adoptions,
}: {
  readonly item: SharedCatalogueItem;
  readonly canManage: boolean;
  readonly adoptions: readonly CatalogueAdoption[];
}) {
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const names = useGroupNames();
  const status = ITEM_STATUS[item.status];
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{item.name}</h3>
        <Badge>{t(KIND_KEY[item.kind])}</Badge>
        <Badge tone={status.tone}>{t(status.key)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m73.catalogue.version", {
          version: formatNumber(item.version, locale),
          date: formatDate(item.updatedAt, { locale, timeZone }),
        })}
      </p>
      {adoptions.length === 0 ? (
        <p>{t("m73.catalogue.notUsed")}</p>
      ) : (
        <ul className="space-y-1">
          {adoptions.map((row) => (
            <li key={row.id}>
              {t(row.mode === "inherit" ? "m73.catalogue.inherit" : "m73.catalogue.copy", {
                institution: names.institution(row.institutionId),
                version: formatNumber(row.adoptedVersion, locale),
              })}
            </li>
          ))}
        </ul>
      )}
      {canManage && <CatalogueActions item={item} adoptions={adoptions} />}
    </li>
  );
}
