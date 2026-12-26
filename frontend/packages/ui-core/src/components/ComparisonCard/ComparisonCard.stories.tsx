import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, useText } from "@nexus/i18n";
import { ComparisonCard } from "./ComparisonCard";

const meta: Meta<typeof ComparisonCard> = {
  title: "Components/ComparisonCard",
  component: ComparisonCard,
};

export default meta;
type Story = StoryObj<typeof ComparisonCard>;

const VALUES = [420, 310, 505, 260, 390];

function Example({ count = VALUES.length, loading = false, incomplete = false }) {
  const t = useText();
  return (
    <div className="max-w-md">
      <ComparisonCard
        title={t("term.learners")}
        points={VALUES.slice(0, count).map((value, index) => ({
          label: String(2021 + index),
          value,
          valueText: formatNumber(value, "en"),
        }))}
        chartLabel={t("term.learners")}
        tableLabel={t("common.details")}
        columns={[t("common.name"), t("term.learners")]}
        emptyText={t("common.empty")}
        updated={t("m28.page.asOf", { time: "09:30" })}
        incomplete={incomplete ? t("common.pending") : undefined}
        loading={loading}
      />
    </div>
  );
}

export const Default: Story = { render: () => <Example /> };
export const Incomplete: Story = { render: () => <Example incomplete /> };
export const Empty: Story = { render: () => <Example count={0} /> };
export const Loading: Story = { render: () => <Example loading /> };
