import type { Meta, StoryObj } from "@storybook/react-vite";
import { useText } from "@nexus/i18n";
import { Paper, type PaperFormat } from "./Paper";

const meta: Meta<typeof Paper> = { title: "Components/Paper", component: Paper };
export default meta;
type Story = StoryObj<typeof Paper>;
function Sample({ format, locale }: { format: PaperFormat; locale: string }) {
  const t = useText();
  return (
    <Paper heading={t("common.details")} locale={locale} format={format} sensitive draft>
      <p>
        {t("common.status")} · {t("common.pending")}
      </p>
    </Paper>
  );
}
export const Default: Story = {
  render: (_, context) => <Sample locale={String(context.globals["locale"] ?? "en")} format="a4" />,
};
export const Letter: Story = {
  render: (_, context) => (
    <Sample locale={String(context.globals["locale"] ?? "en")} format="letter" />
  ),
};
export const Receipt: Story = {
  render: (_, context) => (
    <Sample locale={String(context.globals["locale"] ?? "en")} format="receipt80" />
  ),
};
export const Narrow: Story = {
  render: (_, context) => (
    <Sample locale={String(context.globals["locale"] ?? "en")} format="receipt58" />
  ),
};
export const Card: Story = {
  render: (_, context) => (
    <Sample locale={String(context.globals["locale"] ?? "en")} format="card" />
  ),
};
