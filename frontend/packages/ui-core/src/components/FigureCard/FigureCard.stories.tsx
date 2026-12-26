import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, useText } from "@nexus/i18n";
import { FigureCard } from "./FigureCard";

const meta: Meta<typeof FigureCard> = {
  title: "Components/FigureCard",
  component: FigureCard,
};

export default meta;
type Story = StoryObj<typeof FigureCard>;

function States() {
  const t = useText();
  const n = (value: number) => formatNumber(value, "en");
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <FigureCard
        label={t("term.learners")}
        value={n(1240)}
        change={{ direction: "up", text: t("m28.trend.up"), tone: "positive" }}
        updated={t("m28.page.asOf", { time: "09:30" })}
      />
      <FigureCard
        label={t("common.pending")}
        value={n(36)}
        change={{ direction: "up", text: t("m28.trend.up"), tone: "negative" }}
      />
      <FigureCard
        label={t("common.active")}
        value={n(4)}
        change={{ direction: "flat", text: t("m28.trend.flat") }}
        incomplete={t("common.pending")}
        updated={t("m28.page.asOf", { time: "09:30" })}
      />
      <FigureCard label={t("common.status")} value={t("common.empty")} empty />
      <FigureCard label={t("common.details")} value="" loading />
    </div>
  );
}

export const AllStates: Story = { render: () => <States /> };
