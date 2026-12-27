import type { Meta, StoryObj } from "@storybook/react-vite";
import { useText } from "@nexus/i18n";
import { useState } from "react";
import { Combobox } from "./Combobox";

const meta: Meta<typeof Combobox> = { title: "Components/Combobox", component: Combobox };
export default meta;
type Story = StoryObj<typeof Combobox>;

const NAMES = ["Arun Kumar", "Arunima S", "Divya R", "Kavya M", "Tharun P", "Yazhini K"];
const PEOPLE = NAMES.map((label, n) => ({ value: `p${n}`, label, hint: `MAT-2024-${100 + n}` }));

function DefaultView() {
  const t = useText();
  const [value, setValue] = useState("");
  const [text, setText] = useState("");
  const options = PEOPLE.filter((row) => row.label.toLowerCase().includes(text.toLowerCase()));
  const field = {
    label: t("common.search"),
    options: options.slice(0, 4),
    total: options.length,
    value,
    valueLabel: PEOPLE.find((row) => row.value === value)?.label ?? "",
    onChange: setValue,
    onSearch: setText,
  };
  return (
    <div className="min-h-96 max-w-sm space-y-4">
      <Combobox {...field} required description={t("common.optional")} />
      <Combobox {...field} error={t("common.required")} />
      <Combobox {...field} disabled />
    </div>
  );
}

export const Default: Story = { render: () => <DefaultView /> };
