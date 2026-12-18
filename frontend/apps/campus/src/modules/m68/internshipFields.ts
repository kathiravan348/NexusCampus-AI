import type { MessageKey } from "@nexus/i18n";
import type { InternshipFieldKey, InternshipFormValues } from "./actionError";

/** One text / number input of the internship form. */
export interface TextFieldSpec {
  readonly key: keyof InternshipFormValues;
  readonly label: MessageKey;
  readonly errorKey: InternshipFieldKey;
  readonly extraClear?: InternshipFieldKey;
  readonly type?: string;
  readonly required?: boolean;
  readonly step?: string;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
}

export const INTERNSHIP_INPUT_FIELDS: readonly TextFieldSpec[] = [
  { key: "hostName", label: "m68.internship.field.hostName", errorKey: "hostName", required: true },
  { key: "role", label: "m68.internship.field.role", errorKey: "role", required: true },
  {
    key: "supervisorName",
    label: "m68.internship.field.supervisorName",
    errorKey: "supervisorName",
    required: true,
  },
  {
    key: "supervisorEmail",
    label: "m68.internship.field.supervisorEmail",
    errorKey: "supervisorEmail",
    type: "email",
    required: true,
  },
  {
    key: "startsOn",
    label: "m68.internship.field.startsOn",
    errorKey: "startsOn",
    extraClear: "endsOn",
    type: "date",
    required: true,
  },
  {
    key: "endsOn",
    label: "m68.internship.field.endsOn",
    errorKey: "endsOn",
    type: "date",
    required: true,
  },
  {
    key: "requiredHours",
    label: "m68.internship.field.requiredHours",
    errorKey: "requiredHours",
    type: "number",
    required: true,
    min: 1,
    max: 4000,
  },
  {
    key: "credits",
    label: "m68.internship.field.credits",
    errorKey: "credits",
    type: "number",
    step: "0.5",
    min: 0,
    max: 60,
  },
  {
    key: "stipend",
    label: "m68.internship.field.stipend",
    errorKey: "stipendMonthly",
    extraClear: "currency",
    type: "number",
    step: "0.01",
    min: 0,
  },
  {
    key: "currency",
    label: "m68.internship.field.currency",
    errorKey: "currency",
    extraClear: "stipendMonthly",
    maxLength: 3,
  },
];
