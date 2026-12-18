import {
  SportTeamInputSchema,
  SportTeamPatchSchema,
  TeamGenderSchema,
  type SportTeam,
  type TeamGender,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddTeam, useMe, useUpdateTeam } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { useM49StaffName } from "../m49/StaffPicker";
import { m65ErrorKey, serverFieldPaths, useM65Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./TeamsTab";

type TeamField = "sport" | "name" | "coaches";

function TeamForm({
  team,
  teams,
  onClose,
  onSuccess,
}: {
  readonly team?: SportTeam;
  readonly teams: readonly SportTeam[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const staffName = useM49StaffName();
  const addTeam = useAddTeam();
  const updateTeam = useUpdateTeam();

  const coachOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const p of me.data?.roleProfiles ?? []) {
      if (p.kind === "staff" && p.status === "active") ids.add(p.id);
    }
    for (const row of teams) for (const cid of row.coachStaffProfileIds) ids.add(cid);
    return [...ids].map((id, i) => ({ value: id, label: staffName(id, i) }));
  }, [me.data, teams, staffName]);

  const [sport, setSport] = useState(team?.sport ?? "");
  const [name, setName] = useState(team?.name ?? "");
  const [ageGroup, setAgeGroup] = useState(team?.ageGroup ?? "");
  const [gender, setGender] = useState<TeamGender>(team?.gender ?? "mixed");
  const [coaches, setCoaches] = useState<string[]>(() =>
    team ? [...team.coachStaffProfileIds] : [coachOptions[0]?.value ?? ""],
  );
  const [active, setActive] = useState(team?.active ?? true);
  const [errors, setErrors] = useState<Partial<Record<TeamField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const busy = addTeam.isPending || updateTeam.isPending;
  const effectiveCoaches = coaches.map(
    (c, idx) => c || (idx === 0 ? (coachOptions[0]?.value ?? "") : ""),
  );
  const genderOptions = TeamGenderSchema.options.map((value) => ({
    value,
    label: t(`m65.team.gender.${camel(value)}`),
  }));
  const clear = (f: TeamField) => (
    setErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m65.action.offline");
    const next: Partial<Record<TeamField, MessageKey>> = {};
    const trimmedSport = sport.trim();
    const trimmedName = name.trim();
    if (!trimmedSport || trimmedSport.length > 40) next.sport = "m65.team.error.sport";
    if (!trimmedName || trimmedName.length > 120) next.name = "m65.team.error.name";
    const picked = effectiveCoaches.filter(Boolean);
    if (picked.length < 1 || picked.length > 4 || new Set(picked).size !== picked.length) {
      next.coaches = "m65.team.error.coaches";
    }
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const payload = {
      sport: trimmedSport,
      name: trimmedName,
      ageGroup: ageGroup.trim() || null,
      gender,
      coachStaffProfileIds: picked,
      active,
    };
    if (!(team ? SportTeamPatchSchema : SportTeamInputSchema).safeParse(payload).success) {
      return setSubmitError("m65.action.invalid");
    }
    setErrors({});
    setSubmitError(null);
    try {
      if (team) {
        await updateTeam.mutateAsync({ teamId: team.id, input: payload });
        onClose();
        onSuccess("m65.team.updated");
      } else {
        await addTeam.mutateAsync(payload);
        onClose();
        onSuccess("m65.team.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const mapped: Partial<Record<TeamField, MessageKey>> = {};
      if (paths.has("sport")) mapped.sport = "m65.team.error.sport";
      if (paths.has("name")) mapped.name = "m65.team.error.name";
      if (paths.has("coachStaffProfileIds")) mapped.coaches = "m65.team.error.coaches";
      if (Object.keys(mapped).length > 0) return (setErrors(mapped), setSubmitError(null));
      setSubmitError(m65ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m65.team.field.sport")}
          value={sport}
          required
          maxLength={40}
          className="min-h-11"
          onChange={(e) => (setSport(e.target.value), clear("sport"))}
          {...(errors.sport ? { error: t(errors.sport) } : {})}
        />
        <Input
          label={t("m65.team.field.name")}
          value={name}
          required
          maxLength={120}
          className="min-h-11"
          onChange={(e) => (setName(e.target.value), clear("name"))}
          {...(errors.name ? { error: t(errors.name) } : {})}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m65.team.field.ageGroup")}
          value={ageGroup}
          maxLength={20}
          className="min-h-11"
          onChange={(e) => (setAgeGroup(e.target.value), setSubmitError(null))}
        />
        <Select
          label={t("m65.team.field.gender")}
          options={genderOptions}
          value={gender}
          className="min-h-11"
          onChange={(e) => setGender(e.target.value as TeamGender)}
        />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-body-sm font-medium text-text-primary">
            {t("m65.team.field.coaches")}
          </span>
          {effectiveCoaches.length < 4 && coachOptions.length > effectiveCoaches.length && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => {
                const unused = coachOptions.find((o) => !effectiveCoaches.includes(o.value));
                setCoaches((prev) => [...prev, unused?.value ?? coachOptions[0]?.value ?? ""]);
                clear("coaches");
              }}
            >
              {t("m65.team.field.addCoach")}
            </Button>
          )}
        </div>
        {effectiveCoaches.map((cid, idx) => (
          <div key={idx} className="flex flex-wrap items-end gap-2">
            <div className="min-w-44 flex-1">
              <Select
                label={t("m65.team.field.coachIndex", { index: idx + 1 })}
                options={coachOptions}
                value={cid}
                required
                className="min-h-11"
                onChange={(e) => {
                  const next = [...effectiveCoaches];
                  next[idx] = e.target.value;
                  setCoaches(next);
                  clear("coaches");
                }}
              />
            </div>
            {effectiveCoaches.length > 1 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => (
                  setCoaches(effectiveCoaches.filter((_, i) => i !== idx)),
                  clear("coaches")
                )}
              >
                {t("m65.team.field.removeCoach")}
              </Button>
            )}
          </div>
        ))}
        {errors.coaches && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(errors.coaches)}
          </p>
        )}
      </div>
      <Switch
        label={t("m65.team.field.active")}
        checked={active}
        containerClassName="min-h-11 items-center"
        onCheckedChange={setActive}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={busy}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={busy ? t("m65.action.saving") : t("m65.team.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to add or edit a sports team (`m65.sports.manage`). No delete. */
export function TeamDialog({
  team,
  teams,
  onNotice,
}: {
  readonly team?: SportTeam;
  readonly teams: readonly SportTeam[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM65Permission("m65.sports.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  const isEdit = team !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant={isEdit ? "secondary" : "primary"}
          size={isEdit ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m65.team.edit.open" : "m65.team.add.open")}
        </Button>
      }
      title={t(isEdit ? "m65.team.edit.title" : "m65.team.add.title")}
      description={t(isEdit ? "m65.team.edit.description" : "m65.team.add.description")}
    >
      {open && (
        <TeamForm
          {...(team ? { team } : {})}
          teams={teams}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
