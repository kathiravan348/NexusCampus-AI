import {
  InternationalProfileInputSchema,
  InternationalProfilePatchSchema,
  InternationalSponsorSchema,
  type InternationalProfile,
  type InternationalSponsor,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddInternationalProfile, useUpdateInternationalProfile } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import {
  countryOptions,
  ISO_DATE_RE,
  m69ErrorKey,
  PASSPORT_LAST4_RE,
  serverFieldPaths,
  useLearnerOptions,
  useM69Permission,
} from "./actionError";

type ProfileField =
  | "learnerId"
  | "nationality"
  | "secondNationality"
  | "passportLast4"
  | "passportExpiresOn"
  | "arrivalOn";

interface ProfileDraft {
  learnerId: string;
  nationality: string;
  secondNationality: string;
  passportLast4: string;
  passportExpiresOn: string;
  sponsor: InternationalSponsor;
  arrivalOn: string;
}

function initialDraft(profile?: InternationalProfile): ProfileDraft {
  return {
    learnerId: profile?.learnerId ?? "",
    nationality: profile?.nationality ?? "ES",
    secondNationality: profile?.secondNationality ?? "",
    passportLast4: profile?.passportLast4 ?? "",
    passportExpiresOn: profile?.passportExpiresOn ?? "",
    sponsor: profile?.sponsor ?? "self",
    arrivalOn: profile?.arrivalOn ?? "",
  };
}

function validateDraft(
  draft: ProfileDraft,
  requireLearner: boolean,
): Partial<Record<ProfileField, MessageKey>> {
  const errors: Partial<Record<ProfileField, MessageKey>> = {};
  if (requireLearner && !draft.learnerId) errors.learnerId = "m69.profile.form.learnerRequired";
  if (draft.secondNationality && draft.secondNationality === draft.nationality) {
    errors.secondNationality = "m69.profile.form.secondNationalitySame";
  }
  if (!PASSPORT_LAST4_RE.test(draft.passportLast4.trim())) {
    errors.passportLast4 = "m69.profile.form.passportLast4Invalid";
  }
  if (!ISO_DATE_RE.test(draft.passportExpiresOn.trim())) {
    errors.passportExpiresOn = "m69.profile.form.dateRequired";
  }
  if (draft.arrivalOn.trim() && !ISO_DATE_RE.test(draft.arrivalOn.trim())) {
    errors.arrivalOn = "m69.profile.form.dateRequired";
  }
  return errors;
}

/** Shared cancel + submit footer for M69 online-only dialogs (44px targets). */
export function DialogFooter({
  online,
  pending,
  submitKey,
  variant = "primary",
  onClose,
  onClick,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly submitKey: MessageKey;
  readonly variant?: "primary" | "danger";
  readonly onClose: () => void;
  readonly onClick?: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-wrap justify-end gap-2 pt-2">
      <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={onClose}>
        {t("m69.action.cancel")}
      </Button>
      <Button
        type={onClick ? "button" : "submit"}
        variant={variant}
        size="sm"
        className="min-h-11"
        disabled={!online || pending}
        onClick={onClick}
      >
        {t(submitKey)}
      </Button>
    </div>
  );
}

/** Online-only add / edit international profile dialog (`m69.international.manage`). */
export function ProfileDialog({
  profile,
  onNotice,
}: {
  readonly profile?: InternationalProfile;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  const isEdit = profile !== undefined;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size="sm"
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m69.action.edit" : "m69.profile.add")}
        </Button>
      }
      title={t(isEdit ? "m69.profile.editTitle" : "m69.profile.addTitle")}
    >
      {open && (
        <ProfileForm
          profile={profile}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onNotice("m69.profile.saved");
          }}
        />
      )}
    </Modal>
  );
}

function ProfileForm({
  profile,
  onClose,
  onSaved,
}: {
  readonly profile?: InternationalProfile;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const isEdit = profile !== undefined;
  const learners = useLearnerOptions();
  const addProfile = useAddInternationalProfile();
  const updateProfile = useUpdateInternationalProfile();
  const [draft, setDraft] = useState<ProfileDraft>(() => initialDraft(profile));
  const [fields, setFields] = useState<Partial<Record<ProfileField, MessageKey>>>({});
  const [error, setError] = useState<MessageKey | null>(null);

  const selectedLearnerId = draft.learnerId || learners[0]?.value || "";
  const countries = countryOptions(locale, [profile?.nationality, profile?.secondNationality]);
  const secondOptions = [{ value: "", label: t("m69.profile.form.noneOption") }, ...countries];
  const sponsorOptions = InternationalSponsorSchema.options.map((value) => ({
    value,
    label: t(`m69.learner.sponsor.${camel(value)}`),
  }));
  const pending = addProfile.isPending || updateProfile.isPending;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const current = { ...draft, learnerId: selectedLearnerId };
    const nextErrors = validateDraft(current, !isEdit);
    if (Object.keys(nextErrors).length > 0) {
      setFields(nextErrors);
      setError(null);
      return;
    }
    const base = {
      nationality: current.nationality,
      secondNationality: current.secondNationality || null,
      passportLast4: current.passportLast4.trim(),
      passportExpiresOn: current.passportExpiresOn.trim(),
      sponsor: current.sponsor,
      arrivalOn: current.arrivalOn.trim() || null,
    };
    setFields({});
    setError(null);
    try {
      if (isEdit) {
        const parsed = InternationalProfilePatchSchema.safeParse(base);
        if (!parsed.success) return setError("m69.action.invalid");
        await updateProfile.mutateAsync({ profileId: profile.id, input: parsed.data });
      } else {
        const parsed = InternationalProfileInputSchema.safeParse({
          learnerId: current.learnerId,
          ...base,
        });
        if (!parsed.success) return setError("m69.action.invalid");
        await addProfile.mutateAsync(parsed.data);
      }
      onSaved();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const serverErrs: Partial<Record<ProfileField, MessageKey>> = {};
      if (paths.has("secondNationality"))
        serverErrs.secondNationality = "m69.profile.form.secondNationalitySame";
      if (paths.has("passportLast4"))
        serverErrs.passportLast4 = "m69.profile.form.passportLast4Invalid";
      if (paths.has("passportExpiresOn"))
        serverErrs.passportExpiresOn = "m69.profile.form.dateRequired";
      if (paths.has("arrivalOn")) serverErrs.arrivalOn = "m69.profile.form.dateRequired";
      setFields(serverErrs);
      setError(m69ErrorKey(err, isEdit ? undefined : { conflictKey: "m69.profile.duplicate" }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      {!isEdit && (
        <Select
          label={t("m69.profile.form.learner")}
          options={learners}
          value={selectedLearnerId}
          error={fields.learnerId ? t(fields.learnerId) : undefined}
          onChange={(e) => setDraft({ ...draft, learnerId: e.target.value })}
        />
      )}
      <Select
        label={t("m69.profile.form.nationality")}
        options={countries}
        value={draft.nationality}
        error={fields.nationality ? t(fields.nationality) : undefined}
        onChange={(e) => setDraft({ ...draft, nationality: e.target.value })}
      />
      <Select
        label={t("m69.profile.form.secondNationality")}
        options={secondOptions}
        value={draft.secondNationality}
        error={fields.secondNationality ? t(fields.secondNationality) : undefined}
        onChange={(e) => setDraft({ ...draft, secondNationality: e.target.value })}
      />
      <Input
        label={t("m69.profile.form.passportLast4")}
        value={draft.passportLast4}
        error={fields.passportLast4 ? t(fields.passportLast4) : undefined}
        onChange={(e) => setDraft({ ...draft, passportLast4: e.target.value })}
      />
      <Input
        type="date"
        label={t("m69.profile.form.passportExpiresOn")}
        value={draft.passportExpiresOn}
        error={fields.passportExpiresOn ? t(fields.passportExpiresOn) : undefined}
        onChange={(e) => setDraft({ ...draft, passportExpiresOn: e.target.value })}
      />
      <Select
        label={t("m69.profile.form.sponsor")}
        options={sponsorOptions}
        value={draft.sponsor}
        onChange={(e) => setDraft({ ...draft, sponsor: e.target.value as InternationalSponsor })}
      />
      <Input
        type="date"
        label={t("m69.profile.form.arrivalOn")}
        value={draft.arrivalOn}
        error={fields.arrivalOn ? t(fields.arrivalOn) : undefined}
        onChange={(e) => setDraft({ ...draft, arrivalOn: e.target.value })}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
      <DialogFooter
        online={online}
        pending={pending}
        submitKey="m69.profile.save"
        onClose={onClose}
      />
    </form>
  );
}
