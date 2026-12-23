import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, useText } from "@nexus/i18n";
import { SeriesChart, type ChartKind } from "./SeriesChart";

const meta: Meta<typeof SeriesChart> = {
  title: "Components/SeriesChart",
  component: SeriesChart,
};

export default meta;
type Story = StoryObj<typeof SeriesChart>;

const VALUES = [420, 310, 505, 260, 390, 120];

function Example({ kind, count = VALUES.length }: { kind: ChartKind; count?: number }) {
  const t = useText();
  const points = VALUES.slice(0, count).map((value, index) => ({
    label: String(2021 + index),
    value,
    valueText: formatNumber(value, "en"),
  }));
  return (
    <div className="max-w-md">
      <SeriesChart kind={kind} points={points} label={t("common.status")} />
    </div>
  );
}

export const Bar: Story = { render: () => <Example kind="bar" /> };
export const Line: Story = { render: () => <Example kind="line" /> };
export const Pie: Story = { render: () => <Example kind="pie" /> };
export const OneNumber: Story = { render: () => <Example kind="kpi" count={1} /> };
export const Empty: Story = { render: () => <Example kind="bar" count={0} /> };
