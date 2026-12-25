import {
  GradingSchemeInputSchema,
  GradingSchemeKindSchema,
  type GradingScheme,
  type GradingSchemeKind,
  type Institution,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveGradingScheme } from "@nexus/services";
import { Button, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { FormAlert, FormFooter, institutionOptions, refusedPath } from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";
import { SCHEME_LABELS } from "./labels";

const FORM = "m20-scheme-form";
const EMPTY = { code: "", label: "", from: "", point: "" };
type Band = typeof EMPTY;
const FIELDS = [
  ["code", "m20.scheme.code", 8],
  ["label", "m20.scheme.label", 40],
  ["from", "m20.scheme.from", 6],
  ["point", "m20.scheme.point", 4],
] as const;
const number = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

export interface SchemeDialogProps {
  /** `null` adds a scheme. */
  readonly scheme: GradingScheme | null;
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a grading scheme (NEX-810). Each grade ends where the next higher one starts. */
export function SchemeDialog({ scheme, institutions, online, onClose }: SchemeDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveGradingScheme();
  const [institutionId, setInstitutionId] = useState(
    scheme?.institutionId ?? institutions[0]?.id ?? "",
  );
  const [name, setName] = useState(scheme?.name ?? "");
  const [kind, setKind] = useState<GradingSchemeKind>(scheme?.kind ?? "letter");
  const [rows, setRows] = useState<readonly Band[]>(() =>
    scheme
      ? [...scheme.bands]
          .sort((a, b) => b.minPercent - a.minPercent)
          .map((band) => ({
            code: band.code,
            label: band.label,
            from: String(band.minPercent),
            point: band.gradePoint === null ? "" : String(band.gradePoint),
          }))
      : [EMPTY, { ...EMPTY, from: "0" }],
  );
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const starts = rows.map((row) => number(row.from));
  const bands = rows.map((row, index) => ({
    code: row.code,
    label: row.label,
    minPercent: starts[index]!,
    maxPercent: Math.min(100, ...starts.filter((from) => from > starts[index]!)),
    gradePoint: row.point.trim() === "" ? null : number(row.point),
  }));
  const input = { institutionId, name, kind, bands };
  const problems = tried ? problemsOf(GradingSchemeInputSchema, input) : new Set<string>();
  const wrongField = { code: "code", label: "label", from: "minPercent", point: "gradePoint" };
  const bandWrong = (index: number, field: keyof Band) =>
    problems.has(`bands.${index}.${wrongField[field]}`) ||
    (tried && field === "from" && starts.indexOf(starts[index]!) !== index);

  async function submit() {
    setTried(true);
    setAlert(null);
    const parsed = GradingSchemeInputSchema.safeParse(input);
    if (!parsed.success) {
      const only = parsed.error.issues.every((issue) => issue.path.join(".") === "bands");
      if (only) setAlert("m20.scheme.startAtZero");
      return focusFirstProblem(FORM);
    }
    try {
      await save.mutateAsync({ id: scheme?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      setAlert(
        refusedPath(error)?.path === "name" ? "m20.scheme.nameTaken" : "m15.write.saveFailed",
      );
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={t(scheme ? "m20.scheme.edit" : "m20.scheme.add")}
      description={t("m20.scheme.intro")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={save.isPending}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form
        id={FORM}
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormAlert messageKey={alert} />
        {!scheme && institutions.length > 1 && (
          <Select
            label={t("m15.write.institution")}
            required
            value={institutionId}
            options={institutionOptions(institutions)}
            onChange={(event) => setInstitutionId(event.target.value)}
          />
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label={t("m15.addDialog.name")}
            required
            maxLength={200}
            value={name}
            error={problems.has("name") ? t("common.required") : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          <Select
            label={t("m20.setup.kind")}
            required
            value={kind}
            options={GradingSchemeKindSchema.options.map((value) => ({
              value,
              label: t(SCHEME_LABELS[value]),
            }))}
            onChange={(event) => setKind(event.target.value as GradingSchemeKind)}
          />
        </div>
        {rows.map((row, index) => (
          <fieldset
            key={index}
            className="grid grid-cols-2 gap-3 rounded-md border border-border-default p-3 sm:grid-cols-4"
          >
            <legend className="px-1 text-body font-semibold">
              {t("m20.scheme.grade", { number: index + 1 })}
            </legend>
            {FIELDS.map(([field, label, max]) => (
              <Input
                key={field}
                label={t(label)}
                required={field !== "point"}
                numeric={field === "from" || field === "point"}
                maxLength={max}
                value={row[field]}
                error={bandWrong(index, field) ? t("m20.scheme.wrong") : undefined}
                onChange={(event) =>
                  setRows(
                    rows.map((old, at) =>
                      at === index ? { ...row, [field]: event.target.value } : old,
                    ),
                  )
                }
              />
            ))}
            {rows.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                className="col-span-full justify-self-start"
                onClick={() => setRows(rows.filter((_, at) => at !== index))}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t("m20.scheme.remove", { number: index + 1 })}
              </Button>
            )}
          </fieldset>
        ))}
        {rows.length < 20 && (
          <Button variant="secondary" size="sm" onClick={() => setRows([...rows, EMPTY])}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m20.scheme.addGrade")}
          </Button>
        )}
      </form>
    </Modal>
  );
}
