import type { BusPaperKind, TripBusTravel, TripTravelView } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSaveHiredBus } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey } from "./actionError";

const PAPER_KINDS: readonly BusPaperKind[] = [
  "registration",
  "insurance",
  "permit",
  "fitness",
  "driver_licence",
];

interface PaperDraft {
  last4: string;
  validUntil: string;
}

/**
 * Dialog to record a hired bus's company, plate, seats, sealed driver contact and five vehicle/driver
 * papers before departure (NEX-835, D333 (5)). No override for missing or expired papers.
 */
export function HiredBusDialog({
  view,
  bus,
  onNotice,
}: {
  readonly view: TripTravelView;
  readonly bus: TripBusTravel;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const save = useSaveHiredBus(view.tripId);
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState("");
  const [plate, setPlate] = useState("");
  const [seats, setSeats] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [schoolPhone, setSchoolPhone] = useState("");
  const [papers, setPapers] = useState<Record<BusPaperKind, PaperDraft>>(
    () =>
      Object.fromEntries(PAPER_KINDS.map((k) => [k, { last4: "", validUntil: "" }])) as Record<
        BusPaperKind,
        PaperDraft
      >,
  );
  const [error, setError] = useState<MessageKey | null>(null);

  if (!view.canManage || bus.vehicleId !== null) return null;

  function openDialog() {
    setCompany(bus.hired?.company ?? "");
    setPlate(bus.hired?.plate ?? "");
    setSeats(String(bus.hired?.seats ?? bus.seats));
    setDriverName("");
    setDriverPhone("");
    setSchoolPhone(bus.schoolPhone ?? "");
    const next = Object.fromEntries(
      PAPER_KINDS.map((k) => {
        const existing = bus.hired?.papers.find((p) => p.kind === k);
        return [k, { last4: existing?.last4 ?? "", validUntil: existing?.validUntil ?? "" }];
      }),
    ) as Record<BusPaperKind, PaperDraft>;
    setPapers(next);
    setError(null);
    setOpen(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsedSeats = Number(seats);
    if (
      !company.trim() ||
      !plate.trim() ||
      !Number.isInteger(parsedSeats) ||
      parsedSeats < 1 ||
      !driverName.trim() ||
      !driverPhone.trim()
    ) {
      setError("m66.travel.hiredInvalid");
      return;
    }
    const filledPapers = PAPER_KINDS.filter(
      (k) => papers[k].last4.trim() !== "" && papers[k].validUntil.trim() !== "",
    ).map((k) => ({
      kind: k,
      last4: papers[k].last4.trim(),
      validUntil: papers[k].validUntil.trim(),
    }));
    setError(null);
    try {
      await save.mutateAsync({
        busId: bus.busId,
        body: {
          tripVersion: view.tripVersion,
          company: company.trim(),
          plate: plate.trim().toUpperCase(),
          seats: parsedSeats,
          driverName: driverName.trim(),
          driverPhone: driverPhone.trim(),
          ...(schoolPhone.trim() ? { schoolPhone: schoolPhone.trim() } : {}),
          papers: filledPapers,
        },
      });
      setOpen(false);
      onNotice("m66.travel.hiredSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        disabled={!online}
        onClick={openDialog}
      >
        {bus.hired ? t("m66.travel.editHired") : t("m66.travel.recordHired")}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t("m66.travel.hiredDialogTitle", { bus: bus.label })}
        size="lg"
      >
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label={t("m66.travel.companyLabel")}
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
            <Input
              label={t("m66.travel.plateLabel")}
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
            />
            <Input
              type="number"
              min={1}
              max={200}
              label={t("m66.travel.seatsLabel")}
              value={seats}
              onChange={(e) => setSeats(e.target.value)}
            />
            <Input
              label={t("m66.travel.schoolPhoneLabel")}
              value={schoolPhone}
              onChange={(e) => setSchoolPhone(e.target.value)}
            />
            <Input
              label={t("m66.travel.driverNameLabel")}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
            />
            <Input
              label={t("m66.travel.driverPhoneLabel")}
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
            />
          </div>
          <div className="space-y-2 border-t border-border-default pt-2">
            <p className="font-medium text-text-primary">{t("m66.travel.papersHeading")}</p>
            {PAPER_KINDS.map((kind) => (
              <div key={kind} className="grid gap-2 sm:grid-cols-3 sm:items-end">
                <span className="text-body-sm font-medium text-text-primary">
                  {t(`m66.travel.paper.${camel(kind)}` as MessageKey)}
                </span>
                <Input
                  label={t("m66.travel.last4Label")}
                  maxLength={4}
                  value={papers[kind].last4}
                  onChange={(e) =>
                    setPapers((prev) => ({
                      ...prev,
                      [kind]: { ...prev[kind], last4: e.target.value },
                    }))
                  }
                />
                <Input
                  type="date"
                  label={t("m66.travel.validUntilLabel")}
                  value={papers[kind].validUntil}
                  onChange={(e) =>
                    setPapers((prev) => ({
                      ...prev,
                      [kind]: { ...prev[kind], validUntil: e.target.value },
                    }))
                  }
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={save.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
