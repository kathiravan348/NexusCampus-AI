import { VISITOR_PHOTO_MAX_BYTES, type VisitorPass } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useRemoveVisitorPhoto,
  useSetVisitorPhoto,
  useVisitorPhotoLink,
} from "@nexus/services";
import { Button, Field, getDescribedBy } from "@nexus/ui-core";
import { useId, useState, type ChangeEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { ActionModal, FormStatus, m60ErrorKey, useM60Permission } from "./PassesTab";

const TYPES = ["image/jpeg", "image/png"];
const fileInput =
  "block min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

function uploadErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError && error.status !== 422) return m60ErrorKey(error);
  return "m60.photo.notRead";
}

/**
 * A visitor's photo (D280): optional, online only, never kept on the device. Opening it is an audited read, so it
 * loads only when a person opens this window.
 */
export function PassPhoto({
  pass,
  onNotice,
}: {
  readonly pass: VisitorPass;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM60Permission("m60.visitor.manage");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const inputId = useId();
  const link = useVisitorPhotoLink();
  const save = useSetVisitorPhoto();
  const remove = useRemoveVisitorPhoto();
  const hasPhoto = pass.photoFileId !== null;
  const canAdd = canManage && (pass.status === "pre_registered" || pass.status === "checked_in");
  const busy = save.isPending || remove.isPending;

  if (!hasPhoto && !canAdd) return null;

  function handleOpen(next: boolean) {
    setOpen(next);
    setError(null);
    link.reset();
    if (next && hasPhoto) link.mutate(pass.id);
  }

  async function run(action: () => Promise<unknown>, done: MessageKey, keyOf = m60ErrorKey) {
    if (!online) return setError("m60.action.offline");
    setError(null);
    try {
      await action();
      handleOpen(false);
      onNotice(done);
    } catch (err) {
      setError(keyOf(err));
    }
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    if (!TYPES.includes(file.type)) return setError("m60.photo.wrongType");
    if (file.size > VISITOR_PHOTO_MAX_BYTES) return setError("m60.photo.tooLarge");
    void run(() => save.mutateAsync({ passId: pass.id, file }), "m60.photo.saved", uploadErrorKey);
  }

  return (
    <ActionModal
      open={open}
      onOpenChange={handleOpen}
      disabled={!online}
      label={t("m60.photo.open")}
      title={t("m60.photo.title")}
      description={t("m60.photo.description")}
    >
      <div className="space-y-4">
        {hasPhoto && link.isPending && <p role="status">{t("m60.photo.loading")}</p>}
        {hasPhoto && link.isError && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t("m60.photo.cannotOpen")}
          </p>
        )}
        {hasPhoto && link.data && (
          <img
            src={link.data.url}
            alt={t("m60.photo.alt", { name: pass.visitorName })}
            className="mx-auto max-h-64 max-w-full rounded-md border border-border-default object-contain"
          />
        )}
        {canAdd && (
          <Field
            label={t(hasPhoto ? "m60.photo.change" : "m60.photo.choose")}
            htmlFor={inputId}
            description={t("m60.photo.hint")}
          >
            <input
              id={inputId}
              type="file"
              accept={TYPES.join(",")}
              disabled={!online || busy}
              aria-describedby={getDescribedBy(inputId, true, false)}
              className={fileInput}
              onChange={handleFile}
            />
          </Field>
        )}
        {save.isPending && <p role="status">{t("m60.photo.uploading")}</p>}
        <FormStatus online={online} error={error} />
        {hasPhoto && canManage && (
          <Button
            variant="danger"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() =>
              void run(() => remove.mutateAsync({ passId: pass.id }), "m60.photo.removed")
            }
          >
            {remove.isPending ? t("m60.action.saving") : t("m60.photo.remove")}
          </Button>
        )}
      </div>
    </ActionModal>
  );
}
