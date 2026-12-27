import { useText } from "@nexus/i18n";
import { Combobox, Select } from "@nexus/ui-core";
import { useState } from "react";
import { LearnerField, PLAIN_LIST_MAX } from "../../app/PersonField";

export interface PaymentLearnerFieldProps {
  readonly value: string;
  /** Learners with open invoices, by name. */
  readonly learners: readonly { readonly learnerId: string; readonly label: string }[];
  /** `learners` is not the whole list: look for the learner on the server instead. */
  readonly lookUp: boolean;
  readonly onChange: (learnerId: string) => void;
}

/** Who a payment is for: a drop-down for a few learners, typing for many. */
export function PaymentLearnerField(props: PaymentLearnerFieldProps) {
  const { value, learners, lookUp, onChange } = props;
  const t = useText();
  const [words, setWords] = useState("");
  const label = t("m18.recordDialog.learner");
  if (lookUp) return <LearnerField label={label} required value={value} onChange={onChange} />;
  if (learners.length <= PLAIN_LIST_MAX) {
    return (
      <Select
        label={label}
        required
        value={value}
        options={learners.map((row) => ({ value: row.learnerId, label: row.label }))}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  const wanted = words.trim().toLowerCase();
  const fitting = learners.filter((row) => row.label.toLowerCase().includes(wanted));
  return (
    <Combobox
      label={label}
      required
      placeholder={t("common.find.placeholder")}
      value={value}
      valueLabel={learners.find((row) => row.learnerId === value)?.label ?? ""}
      options={fitting
        .slice(0, PLAIN_LIST_MAX)
        .map((row) => ({ value: row.learnerId, label: row.label }))}
      total={fitting.length}
      onSearch={setWords}
      onChange={onChange}
    />
  );
}
