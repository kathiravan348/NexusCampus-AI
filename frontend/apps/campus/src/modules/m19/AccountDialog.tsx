import {
  LedgerAccountInputSchema,
  LedgerAccountKindSchema,
  type Institution,
  type LedgerAccount,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveLedgerAccount } from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  FormAlert,
  FormFooter,
  fieldKey,
  institutionOptions,
  refusedPath,
} from "../m15/structureForm";
import { focusFirstProblem, problemsOf } from "../m18/feeForm";

const FORM = "m19-account-form";

export interface AccountDialogProps {
  /** `null` adds an account. */
  readonly account: LedgerAccount | null;
  readonly accounts: readonly LedgerAccount[];
  readonly institutions: readonly Institution[];
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Adds or changes a ledger account (NEX-808). */
export function AccountDialog({
  account,
  accounts,
  institutions,
  online,
  onClose,
}: AccountDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveLedgerAccount();
  const [tried, setTried] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const { register, control, handleSubmit, watch } = useForm({
    defaultValues: {
      institutionId: account?.institutionId ?? institutions[0]?.id ?? "",
      code: account?.code ?? "",
      name: account?.name ?? "",
      kind: account?.kind ?? "asset",
      parentId: account?.parentId ?? "",
      active: account?.active ?? true,
    },
  });
  const values = watch();
  const parents = accounts.filter(
    (row) =>
      row.institutionId === values.institutionId &&
      row.kind === values.kind &&
      row.id !== account?.id,
  );
  // A parent of another type or institution is not on offer any more.
  const parentId = parents.some((row) => row.id === values.parentId) ? values.parentId : null;
  const draft = { ...values, parentId };
  const problems = tried ? problemsOf(LedgerAccountInputSchema, draft) : new Set<string>();

  const onSubmit = handleSubmit(async () => {
    setTried(true);
    setAlert(null);
    const parsed = LedgerAccountInputSchema.safeParse(draft);
    if (!parsed.success) return focusFirstProblem(FORM);
    try {
      await save.mutateAsync({ id: account?.id ?? null, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      const path = refusedPath(error)?.path;
      if (path === "code") setAlert("m15.write.codeTaken");
      else if (path === "kind") setAlert("m19.accounts.kindUsed");
      else if (path === "parentId") setAlert("m19.accounts.parentRefused");
      else setAlert("m15.write.saveFailed");
    }
  });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(account ? "m19.accounts.edit" : "m19.accounts.add")}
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
      <form id={FORM} onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        {!account && institutions.length > 1 && (
          <Select
            label={t("m19.post.institution")}
            required
            options={institutionOptions(institutions)}
            {...register("institutionId")}
          />
        )}
        <Input
          label={t("m19.accounts.code")}
          description={t("m19.accounts.codeHint")}
          inputMode="numeric"
          required
          error={
            problems.has("code") ? t(fieldKey(values.code, "m19.accounts.codeHint")) : undefined
          }
          {...register("code")}
        />
        <Input
          label={t("m15.addDialog.name")}
          required
          error={
            problems.has("name") ? t(fieldKey(values.name, "m15.addDialog.nameInvalid")) : undefined
          }
          {...register("name")}
        />
        <Select
          label={t("m19.accounts.kind")}
          required
          options={LedgerAccountKindSchema.options.map((kind) => ({
            value: kind,
            label: t(`m19.kind.${kind}`),
          }))}
          {...register("kind")}
        />
        <Select
          label={t("m19.accounts.parent")}
          options={[
            { value: "", label: t("m19.accounts.noParent") },
            ...parents.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` })),
          ]}
          {...register("parentId")}
        />
        <Controller
          control={control}
          name="active"
          render={({ field }) => (
            <Checkbox
              label={t("m15.write.active")}
              description={t("m19.accounts.activeHint")}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
      </form>
    </Modal>
  );
}
