import {
  ClubMembershipInputSchema,
  ClubRoleSchema,
  type Club,
  type ClubMembership,
  type ClubRole,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddClubMember, useLearners, useLeaveClub, usePeople } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  isConflictError,
  m64ErrorKey,
  useM64Permission,
  useOwnStaffProfileId,
} from "./actionError";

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
