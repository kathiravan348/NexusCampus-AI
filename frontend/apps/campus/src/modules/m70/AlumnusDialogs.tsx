import { AlumnusInputSchema, AlumnusPatchSchema, type Alumnus } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useAddAlumnus,
  useUpdateAlumnus,
  useLearners,
  usePeople,
  usePrograms,
} from "@nexus/services";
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
  const learners = useLearners();
  const people = usePeople();
  const programs = usePrograms();
  const none = { value: "", label: t("m70.common.none") };
  const names = new Map(
    people.data?.items.map((person) => [person.id, person.preferredName ?? person.legalName]),
  );

  const fields: Field[] = [
    ...(!alumnus
      ? [
          {
            name: "learnerId",
            label: "m70.field.learner" as const,
            options: [
              none,
              ...(learners.data?.items ?? []).map((learner) => ({
                value: learner.id,
                label: names.get(learner.personId) ?? t("m70.field.learner"),
              })),
            ],
          },
        ]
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
        const learner = learners.data?.items.find((l) => l.id === values["learnerId"]);
        return AlumnusInputSchema.safeParse({
          name: values["name"]?.trim() || (learner && names.get(learner.personId)) || "",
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
