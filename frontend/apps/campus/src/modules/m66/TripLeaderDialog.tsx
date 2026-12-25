import {
  StudentLeaderSetupInputSchema,
  type StudentLeaderSetupInput,
  type TripBus,
  type TripGroupsView,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetTripBusStudentLeader } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey } from "./actionError";

/** Starts or ends the student leader duty of one trip bus: off by default, with a minimum age (D311). */
export function TripLeaderDialog({
  view,
  bus,
  onNotice,
}: {
  readonly view: TripGroupsView;
  readonly bus: TripBus;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const setLeader = useSetTripBusStudentLeader(view.tripId);
  const [open, setOpen] = useState(false);
  const [learnerId, setLearnerId] = useState("");
  const [minimumAge, setMinimumAge] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  const riders = view.placements.filter((p) => p.personKind === "learner" && p.busId === bus.id);
  if (!view.canManage || (riders.length === 0 && !bus.studentLeaderActive)) return null;

  async function save(input: unknown) {
    const parsed = StudentLeaderSetupInputSchema.safeParse(input);
    if (!parsed.success) {
      setError("m66.action.invalid");
      return;
    }
    setError(null);
    try {
      const body: StudentLeaderSetupInput = parsed.data;
      await setLeader.mutateAsync({ busId: bus.id, input: body });
      setOpen(false);
      onNotice(body.active ? "m66.groups.leaderSaved" : "m66.groups.leaderEnded");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save({
      tripVersion: view.tripVersion,
      learnerId: learnerId || null,
      minimumAge: minimumAge ? Number(minimumAge) : null,
      active: true,
    });
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setLearnerId(bus.studentLeaderLearnerId ?? riders[0]?.personRefId ?? "");
          setMinimumAge(bus.studentLeaderMinAge ? String(bus.studentLeaderMinAge) : "");
          setError(null);
        }
      }}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.groups.leaderButton")}
        </Button>
      }
      title={t("m66.groups.leaderTitle", { bus: bus.label })}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-3">
        <Select
          label={t("m66.groups.leaderLearner")}
          options={riders.map((p) => ({ value: p.personRefId, label: p.name }))}
          value={learnerId}
          className="min-h-11"
          onChange={(e) => setLearnerId(e.target.value)}
        />
        <Input
          label={t("m66.groups.leaderMinAge")}
          type="number"
          min={1}
          max={99}
          required
          value={minimumAge}
          className="min-h-11"
          onChange={(e) => setMinimumAge(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          {bus.studentLeaderActive && (
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={setLeader.isPending}
              onClick={() =>
                void save({
                  tripVersion: view.tripVersion,
                  learnerId: null,
                  minimumAge: null,
                  active: false,
                })
              }
            >
              {t("m66.groups.leaderEnd")}
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            className="min-h-11"
            disabled={setLeader.isPending}
          >
            {setLeader.isPending ? t("m66.action.saving") : t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
