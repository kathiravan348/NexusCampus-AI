import {
  AlumnusInputSchema,
  AlumnusPatchSchema,
  type Alumnus,
  type Learner,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  personName,
  useAddAlumnus,
  usePeopleByIds,
  usePrograms,
  useUpdateAlumnus,
} from "@nexus/services";
import { useState } from "react";
import { LearnerField } from "../../app/PersonField";
import { WriteDialog, WriteForm, type Field } from "./DialogFooter";

export function AlumnusDialog({ alumnus }: { alumnus?: Alumnus }) {
  return (
    <WriteDialog
      permission="m70.alumni.manage"
      label={alumnus ? "m70.action.edit" : "m70.action.addAlumnus"}
    >
      {(close) => <AlumnusForm alumnus={alumnus} close={close} />}
    </WriteDialog>
  );
}

function AlumnusForm({ alumnus, close }: { alumnus?: Alumnus; close: (saved?: boolean) => void }) {
  const t = useText();
  const add = useAddAlumnus();
  const update = useUpdateAlumnus();
  const [learner, setLearner] = useState<Learner | null>(null);
  const { byId: people } = usePeopleByIds([learner?.personId]);
  const programs = usePrograms();
  const none = { value: "", label: t("m70.common.none") };

  const fields: Field[] = [
    ...(!alumnus
      ? ([
          {
            name: "learnerId",
            label: "m70.field.learner",
            render: ({ value, onChange }) => (
              <LearnerField
                className="min-h-11"
                label={t("m70.field.learner")}
                noneLabel={t("m70.common.none")}
                value={value}
                onChange={(id, row) => {
                  setLearner(row);
                  onChange(id);
                }}
              />
            ),
          },
        ] satisfies Field[])
      : []),
    { name: "name", label: "m70.field.name", initial: alumnus?.name },
    {
      name: "graduationYear",
      label: "m70.filter.graduationYear",
      type: "number",
      initial: alumnus ? String(alumnus.graduationYear) : "",
    },
    {
      name: "programmeId",
      label: "m70.field.programme",
      initial: alumnus?.programmeId ?? "",
      options: [none, ...(programs.data?.items ?? []).map((p) => ({ value: p.id, label: p.name }))],
    },
    {
      name: "email",
      label: "m70.field.email",
      initial: alumnus?.consentToContact ? (alumnus.email ?? "") : "",
    },
    {
      name: "phone",
      label: "m70.field.phone",
      initial: alumnus?.consentToContact ? (alumnus.phone ?? "") : "",
    },
    { name: "city", label: "m70.field.city", initial: alumnus?.city ?? "" },
    { name: "country", label: "m70.field.country", initial: alumnus?.country ?? "" },
    { name: "employer", label: "m70.field.employer", initial: alumnus?.employer ?? "" },
  ];

  return (
    <WriteForm
      fields={fields}
      close={close}
      conflict={alumnus ? undefined : "m70.action.duplicate"}
      parse={(values) => {
        const person = people.get(learner?.personId ?? "");
        return AlumnusInputSchema.safeParse({
          name: values["name"]?.trim() || (person ? personName(person) : ""),
          graduationYear: Number(values["graduationYear"]),
          programmeId: values["programmeId"] || null,
          city: values["city"]?.trim() || null,
          country: values["country"]?.trim().toUpperCase() || null,
          employer: values["employer"]?.trim() || null,
          email: values["email"]?.trim() || null,
          phone: values["phone"]?.trim() || null,
          learnerId: alumnus?.learnerId ?? learner?.id ?? null,
          personId: alumnus?.personId ?? learner?.personId ?? null,
        });
      }}
      save={(input) => {
        if (!alumnus) return add.mutateAsync(input);
        const { name, graduationYear, programmeId, city, country, employer, email, phone } = input;

        // Masked contact fields start blank. Preserve stored values if a manager leaves them blank.
        const patch = AlumnusPatchSchema.parse({
          name,
          graduationYear,
          programmeId,
          city,
          country,
          employer,
          ...(alumnus.consentToContact || email ? { email } : {}),
          ...(alumnus.consentToContact || phone ? { phone } : {}),
        });
        return update.mutateAsync({ alumnusId: alumnus.id, input: patch });
      }}
    />
  );
}
