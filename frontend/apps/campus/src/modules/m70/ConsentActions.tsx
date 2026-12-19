import {
  AlumnusConsentInputSchema,
  AlumnusStatusInputSchema,
  type Alumnus,
} from "@nexus/contracts";
import { useSetAlumnusConsent, useSetAlumnusStatus } from "@nexus/services";
import { useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

export function ConsentActions({ alumnus }: { alumnus: Alumnus }) {
  const consent = useSetAlumnusConsent();
  const status = useSetAlumnusStatus();
  const allowed = useM70Permission("m70.alumni.manage");
  if (!allowed || alumnus.status === "deceased") return null;

  const next = alumnus.status === "active" ? "unsubscribed" : "active";
  return (
    <div className="flex flex-wrap gap-2">
      {(alumnus.status === "active" || alumnus.consentToContact) && (
        <WriteDialog
          permission="m70.alumni.manage"
          label={
            alumnus.consentToContact ? "m70.action.withdrawConsent" : "m70.action.recordConsent"
          }
        >
          {(close) => (
            <WriteForm
              close={close}
              submitKey="m70.action.confirm"
              note={
                alumnus.consentToContact
                  ? "m70.action.confirmWithdraw"
                  : "m70.action.confirmConsent"
              }
              parse={() =>
                AlumnusConsentInputSchema.safeParse({
                  consentToContact: !alumnus.consentToContact,
                })
              }
              save={(input) => consent.mutateAsync({ alumnusId: alumnus.id, input })}
            />
          )}
        </WriteDialog>
      )}
      {[next, "deceased"].map((value) => (
        <WriteDialog
          key={value}
          permission="m70.alumni.manage"
          label={
            value === "deceased"
              ? "m70.action.markDeceased"
              : value === "active"
                ? "m70.action.reactivate"
                : "m70.action.unsubscribe"
          }
        >
          {(close) => (
            <WriteForm
              close={close}
              submitKey="m70.action.confirm"
              note={
                value === "deceased" ? "m70.action.confirmDeceased" : "m70.action.confirmStatus"
              }
              parse={() => AlumnusStatusInputSchema.safeParse({ status: value })}
              save={(input) => status.mutateAsync({ alumnusId: alumnus.id, input })}
            />
          )}
        </WriteDialog>
      ))}
    </div>
  );
}
