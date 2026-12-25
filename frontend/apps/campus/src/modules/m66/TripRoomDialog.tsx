import type { RoomOccupantKind, TripStaysView } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useSaveStaysPlan } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m66ErrorKey } from "./actionError";

interface RoomDraft {
  stayPlace: string;
  label: string;
  beds: number;
  occupantKind: RoomOccupantKind;
}

/**
 * Dialog to configure overnight stay rooms and night-duty staff for each local night (NEX-833).
 */
export function TripRoomDialog({
  view,
  staffOptions,
  onNotice,
}: {
  readonly view: TripStaysView;
  readonly staffOptions: readonly { readonly id: string; readonly label: string }[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const savePlan = useSaveStaysPlan(view.tripId);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [rooms, setRooms] = useState<RoomDraft[]>(() =>
    view.rooms.length > 0
      ? view.rooms.map((r) => ({
          stayPlace: r.stayPlace,
          label: r.label,
          beds: r.beds,
          occupantKind: r.occupantKind,
        }))
      : [{ stayPlace: "", label: "", beds: 4, occupantKind: "learner" }],
  );
  const [duties, setDuties] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(view.nights.map((n) => [n.night, n.dutyStaff.map((s) => s.staffProfileId)])),
  );

  if (!view.canManage) return null;
  const hasPlacements = view.nights.some((n) => n.rooms.some((r) => r.occupants.length > 0));

  function handleOpen(next: boolean) {
    setOpen(next);
    if (next) {
      setError(null);
      setRooms(
        view.rooms.length > 0
          ? view.rooms.map((r) => ({
              stayPlace: r.stayPlace,
              label: r.label,
              beds: r.beds,
              occupantKind: r.occupantKind,
            }))
          : [{ stayPlace: "", label: "", beds: 4, occupantKind: "learner" }],
      );
      setDuties(
        Object.fromEntries(
          view.nights.map((n) => [n.night, n.dutyStaff.map((s) => s.staffProfileId)]),
        ),
      );
    }
  }

  function toggleDuty(night: string, staffId: string) {
    setDuties((prev) => {
      const list = prev[night] ?? [];
      return {
        ...prev,
        [night]: list.includes(staffId) ? list.filter((s) => s !== staffId) : [...list, staffId],
      };
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const cleanedRooms = hasPlacements
        ? null
        : rooms
            .map((r) => ({
              stayPlace: r.stayPlace.trim(),
              label: r.label.trim(),
              beds: Number(r.beds),
              occupantKind: r.occupantKind,
            }))
            .filter((r) => r.stayPlace && r.label);
      await savePlan.mutateAsync({
        tripVersion: view.tripVersion,
        ...(cleanedRooms && cleanedRooms.length > 0 ? { rooms: cleanedRooms } : { rooms: null }),
        duties: view.nights.map((n) => ({
          night: n.night,
          staffProfileIds: duties[n.night] ?? [],
        })),
      });
      setOpen(false);
      onNotice("m66.stays.planSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={handleOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.stays.planButton")}
        </Button>
      }
      title={t("m66.stays.planTitle")}
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {!hasPlacements && (
          <div className="space-y-2">
            {rooms.map((r, idx) => (
              <div
                key={idx}
                className="grid gap-2 rounded-md border border-border-default p-2 sm:grid-cols-4"
              >
                <Input
                  label={`${t("m66.stays.stayPlace")} ${idx + 1}`}
                  value={r.stayPlace}
                  onChange={(e) =>
                    setRooms((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, stayPlace: e.target.value } : row,
                      ),
                    )
                  }
                  required
                />
                <Input
                  label={`${t("m66.stays.roomLabel")} ${idx + 1}`}
                  value={r.label}
                  onChange={(e) =>
                    setRooms((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)),
                    )
                  }
                  required
                />
                <Input
                  label={`${t("m66.stays.beds")} ${idx + 1}`}
                  type="number"
                  min={1}
                  max={30}
                  value={r.beds}
                  onChange={(e) =>
                    setRooms((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, beds: Number(e.target.value) || 1 } : row,
                      ),
                    )
                  }
                  required
                />
                <Select
                  label={`${t("m66.stays.occupantKind")} ${idx + 1}`}
                  value={r.occupantKind}
                  onChange={(e) =>
                    setRooms((prev) =>
                      prev.map((row, i) =>
                        i === idx
                          ? { ...row, occupantKind: e.target.value as RoomOccupantKind }
                          : row,
                      ),
                    )
                  }
                  options={[
                    { value: "learner", label: t("m66.stays.kind.learner") },
                    { value: "staff", label: t("m66.stays.kind.staff") },
                  ]}
                />
                {rooms.length > 1 && (
                  <div className="sm:col-span-4">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setRooms((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      {t("m66.stays.removeRoom")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setRooms((prev) => [
                  ...prev,
                  {
                    stayPlace: prev[prev.length - 1]?.stayPlace ?? "",
                    label: "",
                    beds: 4,
                    occupantKind: "learner",
                  },
                ])
              }
            >
              {t("m66.stays.addRoom")}
            </Button>
          </div>
        )}

        <div className="space-y-2">
          <p className="font-medium text-text-primary">{t("m66.stays.nightDuty")}</p>
          {view.nights.map((n) => (
            <div key={n.night} className="space-y-1 rounded-md border border-border-default p-2">
              <p className="text-body-sm font-medium text-text-primary">
                {formatDate(n.night, {
                  locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                })}
              </p>
              <div className="flex flex-wrap gap-3">
                {staffOptions.map((s) => (
                  <label key={s.id} className="flex items-center gap-1.5 text-body-sm">
                    <input
                      type="checkbox"
                      checked={(duties[n.night] ?? []).includes(s.id)}
                      onChange={() => toggleDuty(n.night, s.id)}
                    />
                    <span>{s.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={savePlan.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
