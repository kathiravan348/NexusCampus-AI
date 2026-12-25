import { TripGroupsPlanInputSchema, type TripGroupsView } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveTripGroupsPlan } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey } from "./actionError";

interface BusDraft {
  id: string;
  label: string;
  seats: string;
  vehicleId: string | null;
}

interface GroupDraft {
  id: string;
  busIndex: number;
  label: string;
  staffProfileId: string;
}

export function TripGroupDialog({
  view,
  staffOptions,
  onNotice,
}: {
  readonly view: TripGroupsView;
  readonly staffOptions: readonly { readonly id: string; readonly label: string }[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const savePlan = useSaveTripGroupsPlan(view.tripId);
  const [open, setOpen] = useState(false);
  const [buses, setBuses] = useState<BusDraft[]>([]);
  const [groups, setGroups] = useState<GroupDraft[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!view.canManage || view.placements.length > 0) return null;

  function handleOpen(next: boolean) {
    setOpen(next);
    if (next) {
      setBuses(
        view.buses.length > 0
          ? view.buses.map((b) => ({
              id: b.id,
              label: b.label,
              seats: String(b.seats),
              vehicleId: b.vehicleId,
            }))
          : [{ id: "bus-draft-0", label: "", seats: "30", vehicleId: null }],
      );
      const busIndexMap = new Map(view.buses.map((b, i) => [b.id, i]));
      setGroups(
        view.groups.map((g) => ({
          id: g.id,
          busIndex: busIndexMap.get(g.busId) ?? 0,
          label: g.label,
          staffProfileId: g.staffProfileId,
        })),
      );
      setError(null);
    }
  }

  /** Groups name their bus by its place in the list, so the ones after the removed bus move up with it. */
  function removeBus(index: number) {
    setBuses((prev) => prev.filter((_, i) => i !== index));
    setGroups((prev) =>
      prev
        .filter((g) => g.busIndex !== index)
        .map((g) => (g.busIndex > index ? { ...g, busIndex: g.busIndex - 1 } : g)),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = TripGroupsPlanInputSchema.safeParse({
      tripVersion: view.tripVersion,
      buses: buses.map((b) => ({
        label: b.label.trim(),
        seats: Number(b.seats),
        vehicleId: b.vehicleId,
      })),
      groups: groups.map((g) => ({
        busIndex: g.busIndex,
        label: g.label.trim(),
        staffProfileId: g.staffProfileId,
      })),
    });
    if (!parsed.success) {
      setError("m66.action.invalid");
      return;
    }
    setError(null);
    try {
      await savePlan.mutateAsync(parsed.data);
      setOpen(false);
      onNotice("m66.groups.planSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  const busOptions = buses.map((b, i) => ({
    value: String(i),
    label: b.label.trim() || `${t("m66.groups.busFallback")} ${i + 1}`,
  }));

  return (
    <Modal
      open={open}
      onOpenChange={handleOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.groups.planButton")}
        </Button>
      }
      title={t("m66.groups.planTitle")}
    >
      <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="font-medium text-text-primary">{t("m66.groups.busesHeading")}</h5>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() =>
                setBuses((prev) => [
                  ...prev,
                  {
                    id: `bus-${Date.now()}-${prev.length}`,
                    label: "",
                    seats: "30",
                    vehicleId: null,
                  },
                ])
              }
            >
              {t("m66.groups.addBus")}
            </Button>
          </div>
          {buses.map((bus, i) => (
            <div
              key={bus.id}
              className="grid gap-2 rounded-md border border-border-default p-2.5 sm:grid-cols-2"
            >
              <Input
                label={t("m66.groups.busLabel")}
                value={bus.label}
                required
                className="min-h-11"
                onChange={(e) =>
                  setBuses((prev) =>
                    prev.map((row, idx) => (idx === i ? { ...row, label: e.target.value } : row)),
                  )
                }
              />
              <Input
                label={t("m66.groups.seatsLabel")}
                type="number"
                value={bus.seats}
                required
                className="min-h-11"
                onChange={(e) =>
                  setBuses((prev) =>
                    prev.map((row, idx) => (idx === i ? { ...row, seats: e.target.value } : row)),
                  )
                }
              />
              {buses.length > 1 && (
                <div className="sm:col-span-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    onClick={() => removeBus(i)}
                  >
                    {t("m66.groups.removeBus")}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="font-medium text-text-primary">{t("m66.groups.groupsHeading")}</h5>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={staffOptions.length === 0}
              onClick={() =>
                setGroups((prev) => [
                  ...prev,
                  {
                    id: `grp-${Date.now()}-${prev.length}`,
                    busIndex: 0,
                    label: "",
                    staffProfileId: staffOptions[0]?.id ?? "",
                  },
                ])
              }
            >
              {t("m66.groups.addGroup")}
            </Button>
          </div>
          {groups.map((grp, i) => (
            <div
              key={grp.id}
              className="grid gap-2 rounded-md border border-border-default p-2.5 sm:grid-cols-3"
            >
              <Input
                label={t("m66.groups.groupLabel")}
                value={grp.label}
                required
                className="min-h-11"
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((row, idx) => (idx === i ? { ...row, label: e.target.value } : row)),
                  )
                }
              />
              <Select
                label={t("m66.groups.busSelect")}
                options={busOptions}
                value={String(grp.busIndex)}
                className="min-h-11"
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((row, idx) =>
                      idx === i ? { ...row, busIndex: Number(e.target.value) } : row,
                    ),
                  )
                }
              />
              <Select
                label={t("m66.groups.staffSelect")}
                options={staffOptions.map((s) => ({ value: s.id, label: s.label }))}
                value={grp.staffProfileId}
                className="min-h-11"
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((row, idx) =>
                      idx === i ? { ...row, staffProfileId: e.target.value } : row,
                    ),
                  )
                }
              />
              <div className="sm:col-span-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setGroups((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  {t("m66.groups.removeGroup")}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={savePlan.isPending}
            onClick={() => setOpen(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            className="min-h-11"
            disabled={savePlan.isPending}
          >
            {savePlan.isPending ? t("m66.action.saving") : t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
