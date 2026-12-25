import { PlacementInputSchema, type AdmissionOffer, type Application } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAdmissionWrite, useMe } from "@nexus/services";
import { Button, Input, Checkbox, Modal } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { FormAlert, FormFooter } from "../m15/structureForm";

export function PlacementDialog({
  row,
  offer,
  group,
  name,
}: {
  row: Application;
  offer: AdmissionOffer;
  group: string;
  name: string | undefined;
}) {
  const t = useText();
  const permissions = useMe().data?.permissions;
  const manage = permissions?.includes("m13.learner.manage");
  const online = useOnline();
  const form = useId();
  const [action, setAction] = useState<"enrol" | "cancel" | null>(null);
  const [expectedStatus, expectStatus] = useState(row.status);
  const [confirmed, confirm] = useState(false);
  const save = useAdmissionWrite();
  function close() {
    setAction(null);
    confirm(false);
    save.reset();
  }
  if (
    !permissions?.includes("m12.admissions.manage") ||
    offer.status !== "accepted" ||
    !offer.classGroupId ||
    !["accepted", "enrolled"].includes(row.status)
  )
    return null;
  return (
    <div className="space-y-2">
      {row.status === "enrolled" && <p>{t("m12.status.enrolled")}</p>}
      <div className="flex flex-wrap gap-2">
        {row.status === "accepted" && manage && name && (
          <Button size="sm" disabled={!online} onClick={() => setAction("enrol")}>
            {t("m12.place.enrol")}
          </Button>
        )}
        {(row.status === "accepted" || manage) && (
          <Button
            variant="secondary"
            size="sm"
            disabled={!online}
            onClick={() => {
              expectStatus(row.status);
              setAction("cancel");
            }}
          >
            {t("m12.place.cancel")}
          </Button>
        )}
      </div>
      {action && (
        <Modal
          open
          title={t(`m12.place.${action}`)}
          onOpenChange={(open) => {
            if (!open && !save.isPending) close();
          }}
          footer={
            <FormFooter
              form={form}
              online={online}
              busy={save.isPending}
              disabled={!confirmed}
              submitLabel={t("common.save")}
              onClose={close}
            />
          }
        >
          <form
            className="space-y-4"
            id={form}
            onSubmit={(event) => {
              event.preventDefault();
              const result = PlacementInputSchema.safeParse({
                offerId: offer.id,
                classGroupId: offer.classGroupId,
                action,
                confirmed,
                expectedStatus: action === "enrol" ? "accepted" : expectedStatus,
                ...Object.fromEntries(new FormData(event.currentTarget)),
              });
              if (result.success && online && !save.isPending)
                save.mutate({ id: row.id, body: result.data }, { onSuccess: close });
            }}
          >
            <p>
              {row.applicationNumber} · {name} · {group}
            </p>
            <FormAlert messageKey={save.isError ? "m12.write.failed" : null} />
            {action === "enrol" && (
              <>
                <Input
                  label={t("m12.place.number")}
                  name="learnerNumber"
                  required
                  maxLength={40}
                  pattern=".*\S.*"
                />
                <Input label={t("m12.place.start")} name="effectiveFrom" type="date" required />
              </>
            )}
            <Checkbox
              label={t(action === "enrol" ? "m12.place.verify" : "m12.place.review")}
              checked={confirmed}
              onCheckedChange={(v) => confirm(v === true)}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
