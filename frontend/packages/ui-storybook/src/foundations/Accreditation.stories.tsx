import { SOURCE_LOCALE } from "@nexus/i18n";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  AccreditationStory,
  prepareAccreditationStory,
} from "../../../../apps/campus/src/modules/m72/storySupport";

const meta = {
  title: "Campus/Accreditation and inspection",
  component: AccreditationStory,
  args: { state: "ready", locale: SOURCE_LOCALE, theme: "light" },
  loaders: [
    async ({ args }) => {
      await prepareAccreditationStory(args.state);
      return {};
    },
  ],
  render: (args, { globals }) => (
    <AccreditationStory
      key={args.state}
      {...args}
      locale={typeof globals["locale"] === "string" ? globals["locale"] : args.locale}
      theme={globals["theme"] === "dark" ? "dark" : "light"}
    />
  ),
} satisfies Meta<typeof AccreditationStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const Loading: Story = { args: { state: "loading" } };
export const Empty: Story = { args: { state: "empty" } };
export const LoadFailed: Story = { args: { state: "error" } };
export const ReadOnly: Story = { args: { state: "reader" } };
export const Offline: Story = { args: { state: "offline" } };
