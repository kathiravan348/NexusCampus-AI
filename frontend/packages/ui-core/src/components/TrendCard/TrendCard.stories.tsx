import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, useText } from "@nexus/i18n";
import { TrendCard } from "./TrendCard";

const meta: Meta<typeof TrendCard> = {
  title: "Components/TrendCard",
  component: TrendCard,
};

export default meta;
type Story = StoryObj<typeof TrendCard>;

const VALUES = [420, 310, 505, 260, 390];

function Example({ count = VALUES.length, loading = false, incomplete = false }) {
  const t = useText();
  return (
    <div className="max-w-md">
      <TrendCard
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
