import {
  AssetCategorySchema,
  AssetStatusSchema,
  type AssetCategory,
  type AssetStatus,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Select } from "@nexus/ui-core";
import { camel } from "../m38/SupportPlanList";

export interface AssetFilter {
  readonly category?: AssetCategory;
  readonly status?: AssetStatus;
}

/** Shows only assets of one kind or in one state, such as those under repair. */
export function AssetFilters({
  filter,
  onChange,
}: {
  readonly filter: AssetFilter;
  readonly onChange: (filter: AssetFilter) => void;
}) {
  const t = useText();
  const { category, status } = filter;
  const change = (kind?: AssetCategory, state?: AssetStatus) =>
    onChange({ ...(kind ? { category: kind } : {}), ...(state ? { status: state } : {}) });
  return (
    <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
      <Select
        label={t("m57.assets.categoryFilter")}
        className="min-h-11"
        options={[
          { value: "", label: t("m57.assets.allCategories") },
          ...AssetCategorySchema.options.map((value) => ({
            value,
            label: t(`m57.assetCategory.${camel(value)}`),
          })),
        ]}
        value={category ?? ""}
        onChange={(event) => change((event.target.value || undefined) as AssetCategory, status)}
      />
      <Select
        label={t("m57.assets.statusFilter")}
        className="min-h-11"
        options={[
          { value: "", label: t("m57.assets.allStatuses") },
          ...AssetStatusSchema.options.map((value) => ({
            value,
            label: t(`m57.assetStatus.${camel(value)}`),
          })),
        ]}
        value={status ?? ""}
        onChange={(event) => change(category, (event.target.value || undefined) as AssetStatus)}
      />
    </div>
  );
}
