import {
  ClubInputSchema,
  ClubMembershipInputSchema,
  ClubRoleSchema,
  type Club,
  type ClubMembership,
  type ClubRole,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddClubMember,
  useCreateClub,
  useLearners,
  useLeaveClub,
  usePeople,
  useUpdateClub,
} from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import {
  isConflictError,
  m64ErrorKey,
  serverFieldPaths,
  useM64Permission,
  useOwnStaffProfileId,
} from "./actionError";

type ClubField = "name" | "category" | "leaderStaffProfileIds" | "maxMembers";
type ClubFieldErrors = Partial<Record<ClubField, MessageKey>>;

const CLUB_FIELD_KEYS: Readonly<Record<ClubField, MessageKey>> = {
  name: "m64.club.form.nameRequired",
  category: "m64.club.form.categoryRequired",
  leaderStaffProfileIds: "m64.club.form.leadersRequired",
  maxMembers: "m64.club.form.maxMembersInvalid",
};

function mapClubIssues(paths: Iterable<string>): ClubFieldErrors {
  const next: ClubFieldErrors = {};
  for (const path of paths) {
    if (path in CLUB_FIELD_KEYS) next[path as ClubField] = CLUB_FIELD_KEYS[path as ClubField];
  }
  return next;
}

function ClubForm({
  club,
  knownStaffIds,
  onClose,
  onSuccess,
}: {
  readonly club?: Club;
  readonly knownStaffIds: readonly string[];
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const staffName = useStaffName();
  const ownStaffId = useOwnStaffProfileId();
  const createClub = useCreateClub();
  const updateClub = useUpdateClub();
  const pending = createClub.isPending || updateClub.isPending;
  const isEdit = club !== undefined;

  const leaderOptions = useMemo(() => {
    const ids = new Set<string>(knownStaffIds);
    if (ownStaffId) ids.add(ownStaffId);
    for (const id of club?.leaderStaffProfileIds ?? []) ids.add(id);
    return [...ids];
  }, [knownStaffIds, ownStaffId, club]);

  const [name, setName] = useState(club?.name ?? "");
  const [category, setCategory] = useState(club?.category ?? "");
  const [leaders, setLeaders] = useState<readonly string[]>(
    club?.leaderStaffProfileIds ?? (ownStaffId ? [ownStaffId] : leaderOptions.slice(0, 1)),
  );
  const [meetingPattern, setMeetingPattern] = useState(club?.meetingPattern ?? "");
  const [maxMembersText, setMaxMembersText] = useState(
    club?.maxMembers != null ? String(club.maxMembers) : "",
  );
  const [active, setActive] = useState(club?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<ClubFieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const clear = (field: ClubField) => (
    setFieldErrors((prev) => ({ ...prev, [field]: undefined })),
    setSubmitError(null)
  );

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");

    const errors: ClubFieldErrors = {};
    if (!name.trim()) errors.name = "m64.club.form.nameRequired";
    if (!category.trim()) errors.category = "m64.club.form.categoryRequired";
    if (leaders.length === 0 || leaders.length > 5) {
      errors.leaderStaffProfileIds = "m64.club.form.leadersRequired";
    }
    const maxTrim = maxMembersText.trim();
    const maxMembers = maxTrim === "" ? null : /^\d+$/.test(maxTrim) ? Number(maxTrim) : NaN;
    if (
      maxMembers !== null &&
      (!Number.isInteger(maxMembers) || maxMembers < 1 || maxMembers > 500)
    ) {
      errors.maxMembers = "m64.club.form.maxMembersInvalid";
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = ClubInputSchema.safeParse({
      name: name.trim(),
      category: category.trim(),
      leaderStaffProfileIds: [...leaders],
      meetingPattern: meetingPattern.trim() === "" ? null : meetingPattern.trim(),
      maxMembers,
      active,
    });
    if (!parsed.success) {
      const mapped = mapClubIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      return (
        setFieldErrors(mapped),
        setSubmitError(Object.keys(mapped).length > 0 ? null : "m64.action.invalid")
      );
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (isEdit) await updateClub.mutateAsync({ clubId: club.id, input: parsed.data });
      else await createClub.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const mapped = mapClubIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) return (setFieldErrors(mapped), setSubmitError(null));
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Input
        type="text"
        label={t("m64.club.form.name")}
        value={name}
        required
        className="min-h-11"
        onChange={(e) => (setName(e.target.value), clear("name"))}
        {...(fieldErrors.name ? { error: t(fieldErrors.name) } : {})}
      />
      <Input
        type="text"
        label={t("m64.club.form.category")}
        value={category}
        required
        maxLength={40}
        className="min-h-11"
        onChange={(e) => (setCategory(e.target.value), clear("category"))}
        {...(fieldErrors.category ? { error: t(fieldErrors.category) } : {})}
      />
      <fieldset className="space-y-1.5">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m64.club.form.leaders")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {leaderOptions.map((id) => (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-default px-3 text-body-sm"
            >
              <input
                type="checkbox"
                checked={leaders.includes(id)}
                onChange={() => {
                  setLeaders((prev) =>
                    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                  );
                  clear("leaderStaffProfileIds");
                }}
              />
              <span>{staffName(id)}</span>
            </label>
          ))}
        </div>
        {fieldErrors.leaderStaffProfileIds && (
          <p className="text-body-sm text-danger-text">{t(fieldErrors.leaderStaffProfileIds)}</p>
        )}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          label={t("m64.club.form.meetingPattern")}
          value={meetingPattern}
          maxLength={100}
          className="min-h-11"
          onChange={(e) => setMeetingPattern(e.target.value)}
        />
        <Input
          type="text"
          inputMode="numeric"
          label={t("m64.club.form.maxMembers")}
          value={maxMembersText}
          className="min-h-11"
          onChange={(e) => (setMaxMembersText(e.target.value), clear("maxMembers"))}
          {...(fieldErrors.maxMembers ? { error: t(fieldErrors.maxMembers) } : {})}
        />
      </div>
      <div className="flex min-h-11 items-center">
        <Switch label={t("m64.club.form.active")} checked={active} onCheckedChange={setActive} />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m64.action.saving") : t("m64.club.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit club dialog (`m64.events.manage`). */
export function ClubDialog({
  club,
  knownStaffIds,
  onNotice,
}: {
  readonly club?: Club;
  readonly knownStaffIds: readonly string[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = club !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={isEdit ? "secondary" : "primary"}
          size={isEdit ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(isEdit ? "m64.club.edit.open" : "m64.club.add.open")}
        </Button>
      }
      title={t(isEdit ? "m64.club.edit.title" : "m64.club.add.title")}
      description={t(isEdit ? "m64.club.edit.description" : "m64.club.add.description")}
    >
      {open && (
        <ClubForm
          {...(club ? { club } : {})}
          knownStaffIds={knownStaffIds}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice(isEdit ? "m64.club.updated" : "m64.club.created")}
        />
      )}
    </Modal>
  );
}

function AddMemberForm({
  clubId,
  onClose,
  onSuccess,
}: {
  readonly clubId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearners();
  const people = usePeople();
  const addMember = useAddClubMember();

  const learnerOptions = useMemo(() => {
    const names = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: names.get(l.personId) ?? t("m64.club.member.form.learner"),
    }));
  }, [learners.data, people.data, t]);

  const [learnerId, setLearnerId] = useState("");
  const [role, setRole] = useState<ClubRole>("member");
  const [learnerError, setLearnerError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const roleOptions = ClubRoleSchema.options.map((value) => ({
    value,
    label: t(`m64.club.role.${camel(value)}`),
  }));

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");
    if (!effectiveLearnerId)
      return (setLearnerError("m64.club.member.form.learnerRequired"), setSubmitError(null));

    const parsed = ClubMembershipInputSchema.safeParse({
      clubId,
      learnerId: effectiveLearnerId,
      role,
    });
    if (!parsed.success) return setSubmitError("m64.action.invalid");

    setLearnerError(null);
    setSubmitError(null);
    try {
      await addMember.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      if (isConflictError(err)) return setSubmitError("m64.club.member.conflict");
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m64.club.member.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (
          setLearnerId(e.target.value),
          setLearnerError(null),
          setSubmitError(null)
        )}
        {...(learnerError ? { error: t(learnerError) } : {})}
      />
      <Select
        label={t("m64.club.member.form.role")}
        options={roleOptions}
        value={role}
        className="min-h-11"
        onChange={(e) => setRole(e.target.value as ClubRole)}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={addMember.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || addMember.isPending || learnerOptions.length === 0}
        >
          {addMember.isPending ? t("m64.action.saving") : t("m64.club.member.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add club member dialog (manager or club leader, active club only). */
export function AddMemberDialog({
  club,
  onNotice,
}: {
  readonly club: Club;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const ownStaffId = useOwnStaffProfileId();
  const [open, setOpen] = useState(false);

  const canEditMembers =
    canManage || (ownStaffId !== null && club.leaderStaffProfileIds.includes(ownStaffId));
  if (!canEditMembers || !club.active) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m64.club.member.add.open")}
        </Button>
      }
      title={t("m64.club.member.add.title")}
      description={t("m64.club.member.add.description")}
    >
      {open && (
        <AddMemberForm
          clubId={club.id}
          onClose={() => setOpen(false)}
          onSuccess={() => onNotice("m64.club.member.added")}
        />
      )}
    </Modal>
  );
}

/** Online-only leave club action with confirmation (manager or club leader, open membership only). */
export function LeaveClubButton({
  club,
  membership,
  onNotice,
}: {
  readonly club: Club;
  readonly membership: ClubMembership;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const ownStaffId = useOwnStaffProfileId();
  const leaveClub = useLeaveClub();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const canEditMembers =
    canManage || (ownStaffId !== null && club.leaderStaffProfileIds.includes(ownStaffId));
  if (!canEditMembers || membership.leftOn !== null) return null;

  async function confirmLeave() {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await leaveClub.mutateAsync({ membershipId: membership.id });
      setOpen(false);
      onNotice("m64.club.member.left");
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), !next && setError(null))}
      trigger={
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || leaveClub.isPending}
        >
          {t("m64.club.member.leave.open")}
        </Button>
      }
      title={t("m64.club.member.leave.title")}
      description={t("m64.club.member.leave.confirm")}
    >
      {open && (
        <div className="space-y-4">
          {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={leaveClub.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || leaveClub.isPending}
              onClick={() => void confirmLeave()}
            >
              {leaveClub.isPending ? t("m64.action.saving") : t("m64.club.member.leave.submit")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
