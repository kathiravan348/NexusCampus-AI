import { ArchiveLegalHoldInputSchema, type ArchiveRecord } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetArchiveLegalHold } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useId, useState, type FormEvent, type RefObject } from "react";
import { useM88Action, useM88Dialog } from "./actionError";

export function LegalHoldAction({
  record,
  online,
  focusTarget,
}: {
  readonly record: ArchiveRecord;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const hold = useSetArchiveLegalHold();
  const action = useM88Action(online);
  const {
    dialog: placing,
    open,
    cancel,
    closeAfterSave,
  } = useM88Dialog<boolean>(action, focusTarget);
  const [invalid, setInvalid] = useState(false);
  const disabled = !online || action.busy;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (placing === null || disabled || action.pending.current) return;
    const form = new FormData(event.currentTarget);
    const input = ArchiveLegalHoldInputSchema.safeParse({
      legalHold: placing,
      note: placing ? form.get("note") : null,
    });
    if (!input.success) {
      setInvalid(true);
      event.currentTarget.querySelector("textarea")?.focus();
      return;
    }
    if (
      await action.run(
        () => hold.mutateAsync({ recordId: record.id, input: input.data }),
        placing ? "m88.hold.placed" : "m88.hold.lifted",
      )
    ) {
      hold.reset();
      closeAfterSave();
    }
  }

  return (
    <div className="space-y-2">
      <Button
        className="min-h-11"
        disabled={disabled}
        aria-describedby={online ? undefined : "m88-offline"}
        onClick={(event) => {
          setInvalid(false);
          open(!record.legalHold, event.currentTarget);
        }}
      >
        {t(record.legalHold ? "m88.hold.lift" : "m88.hold.place")}
      </Button>
      <Modal
        open={placing !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) cancel();
        }}
        title={t(placing ? "m88.hold.place" : "m88.hold.lift")}
        description={t(placing ? "m88.hold.placeDescription" : "m88.hold.liftDescription")}
      >
        <form noValidate className="space-y-3" onSubmit={(event) => void save(event)}>
          {placing && (
            <Textarea
              name="note"
              label={t("m88.hold.note")}
              required
              maxLength={300}
              disabled={disabled}
              error={invalid ? t("m88.hold.noteError") : undefined}
              onChange={() => setInvalid(false)}
            />
          )}
          {action.error && (
            <p role="alert" className="text-danger-text">
              {t(action.error)}
            </p>
          )}
          <M88DialogButtons online={online} busy={action.busy} cancel={cancel} />
        </form>
      </Modal>
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}

export function M88DialogButtons({
  online,
  busy,
  unavailable = false,
  cancel,
  create = false,
}: {
  readonly online: boolean;
  readonly busy: boolean;
  readonly unavailable?: boolean;
  readonly cancel: () => void;
  readonly create?: boolean;
}) {
  const t = useText();
  const hint = useId();
  return (
    <>
      {!online && <p id={hint}>{t("m88.action.offline")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" variant="secondary" disabled={busy} onClick={cancel}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          className="min-h-11"
          disabled={!online || busy || unavailable}
          aria-describedby={online ? undefined : hint}
        >
          {t(create ? "m88.run.create" : "m88.action.confirm")}
        </Button>
      </div>
    </>
  );
}
