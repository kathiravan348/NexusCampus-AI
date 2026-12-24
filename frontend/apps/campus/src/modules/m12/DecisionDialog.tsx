import { DecisionInputSchema, type AdmissionOffer, type Application } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAdmissionWrite, useMe, useClassGroups } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, useId } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";

export function DecisionDialog({ row, offer }: { row: Application; offer?: AdmissionOffer }) {
  const t = useText();
  const today = todayIn(useRuntime().timeZone);
  const manage = useMe().data?.permissions.includes("m12.admissions.manage");
  const groups = useClassGroups();
  const online = useOnline();
  const form = useId();
  const [action, setAction] = useState<
    "offer" | "waitlist" | "accept" | "decline" | "expire" | null
  >(null);
  const save = useAdmissionWrite();
  function close() {
    setAction(null);
    save.reset();
  }
  if (
    !manage ||
    (!offer &&
      !["submitted", "under_review", "test_scheduled", "waitlisted"].includes(row.status)) ||
    (offer && (row.status !== "offered" || offer.status !== "open"))
  )
    return null;
  const actions = offer
    ? offer.expiresOn < today
      ? (["expire"] as const)
      : (["accept", "decline"] as const)
    : row.status === "waitlisted"
      ? (["offer"] as const)
      : (["offer", "waitlist"] as const);
  const choices = (groups.data?.items ?? []).filter(
    (g) =>
      g.institutionId === row.institutionId &&
      g.programId === row.programId &&
      g.academicYearId === row.academicYearId &&
      (!row.yearLevelId || g.yearLevelId === row.yearLevelId),
  );
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((key) => (
        <Button
          key={key}
          size="sm"
          variant="secondary"
          disabled={!online}
          onClick={() => setAction(key)}
        >
          {t(`m12.write.${key}`)}
        </Button>
      ))}
      {action && (
        <Modal
          open
          title={t(`m12.write.${action}`)}
          onOpenChange={(v) => {
            if (!v && !save.isPending) close();
          }}
          footer={
            <FormFooter
              form={form}
              online={online}
              busy={save.isPending}
              disabled={action === "offer" && !choices.length}
              submitLabel={t("common.save")}
              onClose={close}
            />
          }
        >
          <form
            id={form}
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const result = DecisionInputSchema.safeParse({
                action,
                ...(offer ? { offerId: offer.id } : {}),
                ...Object.fromEntries(new FormData(e.currentTarget)),
              });
              if (result.success && online && !save.isPending)
                save.mutate({ id: row.id, body: result.data }, { onSuccess: close });
            }}
          >
            <p>{row.applicationNumber}</p>
            <FormAlert
              messageKey={
                save.isError
                  ? refusedPath(save.error)?.path === "classGroupId"
                    ? "m12.write.full"
                    : "m12.write.failed"
                  : null
              }
            />
            {action === "offer" && (
              <>
                <Select
                  label={t("m12.write.group")}
                  required
                  name="classGroupId"
                  options={choices.map((r) => ({ value: r.id, label: r.name }))}
                />
                {!choices.length && <p>{t("m12.write.noGroup")}</p>}
                <Input
                  label={t("m12.write.expiry")}
                  name="expiresOn"
                  type="date"
                  required
                  min={today}
                />
              </>
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}
