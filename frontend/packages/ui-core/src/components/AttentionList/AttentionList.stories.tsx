import type { Meta, StoryObj } from "@storybook/react-vite";
import { formatNumber, useText } from "@nexus/i18n";
import { AttentionList, type AttentionUrgency } from "./AttentionList";

const meta: Meta<typeof AttentionList> = {
  title: "Components/AttentionList",
  component: AttentionList,
};

export default meta;
type Story = StoryObj<typeof AttentionList>;

const URGENCIES: readonly AttentionUrgency[] = ["critical", "warning", "info"];

function Example({ empty = false, loading = false, incomplete = false }) {
  const t = useText();
  const words = {
    critical: t("m25.severity.critical"),
    warning: t("m25.severity.warning"),
    info: t("m25.severity.info"),
  };
  return (
    <div className="max-w-xl">
      <AttentionList
        title={t("common.pending")}
        items={
          empty
            ? []
            : URGENCIES.map((urgency, index) => ({
                id: urgency,
                title: <a href="#attention">{t("m28.card.leave")}</a>,
                reason: t("m28.page.asOf", { time: "09:30" }),
                count: formatNumber(3 + index * 40, "en"),
                urgency,
                urgencyText: words[urgency],
              }))
        }
        emptyText={t("common.empty")}
        updated={t("m28.page.asOf", { time: "09:30" })}
        incomplete={incomplete ? t("common.offline") : undefined}
        loading={loading}
      />
    </div>
  );
}

export const Default: Story = { render: () => <Example /> };
export const Incomplete: Story = { render: () => <Example incomplete /> };
export const Empty: Story = { render: () => <Example empty /> };
export const Loading: Story = { render: () => <Example loading /> };
