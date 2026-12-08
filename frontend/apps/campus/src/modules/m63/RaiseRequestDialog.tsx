import { ServiceRequestInputSchema, type ServiceRequestInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRaiseServiceRequest, type useServiceCatalogueItems } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m63ErrorKey } from "./actionError";

type Draft = Pick<ServiceRequestInput, "clientId" | "kind" | "subject" | "body" | "anonymous"> & {
  catalogueItemId: string;
};
const kinds = ["request", "complaint", "grievance"] as const;

export function RaiseRequestDialog({
  catalogue,
  audiences,
}: {
  readonly catalogue: ReturnType<typeof useServiceCatalogueItems>;
  readonly audiences: readonly string[];
}) {
  const t = useText();
  const online = useOnline();
  // Keep the outbox replay handler mounted when the dialog closes.
  const raise = useRaiseServiceRequest();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<"queued" | "saved" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const catalogueItems = catalogue.data?.items.filter(
    (item) => item.active && item.audience.some((audience) => audiences.includes(audience)),
  );
  const needsCatalogue = draft?.kind === "request";
  const canSave =
    !!draft?.subject.trim() &&
    !!draft.body.trim() &&
    (online || draft.kind !== "grievance") &&
    (!needsCatalogue || catalogueItems?.some((item) => item.id === draft.catalogueItemId));

  function changeOpen(open: boolean) {
    if (inFlight.current) return;
    setDraft(
      open
        ? {
            clientId: globalThis.crypto.randomUUID(),
            kind: "request",
            catalogueItemId: "",
            subject: "",
            body: "",
            anonymous: false,
          }
        : null,
    );
    if (open) setNotice(null);
    setError(null);
    raise.reset();
  }

  function update(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : null));
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || inFlight.current || notice === "queued") return;
    if (draft.kind === "grievance" && (!online || navigator.onLine === false)) {
      setError("m63.action.offline");
      return;
    }
    if (!canSave) return;
    const parsed = ServiceRequestInputSchema.safeParse({
      ...draft,
      catalogueItemId: needsCatalogue ? draft.catalogueItemId : null,
      anonymous: draft.kind === "grievance" && draft.anonymous,
      namedPersonIds: [],
      attachmentFileIds: [],
    });
    if (!parsed.success) {
      setError("m63.action.invalid");
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await raise.mutateAsync(parsed.data);
      setNotice(result.queued ? "queued" : "saved");
      setDraft(null);
      raise.reset();
    } catch (failure) {
      setError(m63ErrorKey(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Modal
        open={draft !== null}
        onOpenChange={changeOpen}
        title={t("m63.raise.title")}
        description={t("m63.raise.description")}
        trigger={<Button className="min-h-11">{t("m63.raise.title")}</Button>}
      >
        {draft && (
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <Select
              className="min-h-11"
              label={t("m63.raise.kind")}
              value={draft.kind}
              disabled={busy}
              options={kinds.map((kind) => ({ value: kind, label: t(`m63.kind.${kind}`) }))}
              onChange={(event) => {
                const kind = kinds.find((value) => value === event.target.value);
                if (kind) update({ kind, anonymous: false, catalogueItemId: "" });
              }}
            />
            {needsCatalogue &&
              (!catalogueItems ? (
                <TimeQueryState query={catalogue} />
              ) : catalogueItems.length === 0 ? (
                <p className="text-body-sm text-text-secondary">{t("m63.raise.noCatalogue")}</p>
              ) : (
                <Select
                  className="min-h-11"
                  label={t("m63.raise.catalogue")}
                  value={draft.catalogueItemId}
                  disabled={busy}
                  options={[
                    { value: "", label: t("m63.raise.chooseCatalogue") },
                    ...catalogueItems.map((item) => ({ value: item.id, label: item.name })),
                  ]}
                  onChange={(event) => update({ catalogueItemId: event.target.value })}
                />
              ))}
            <Input
              className="min-h-11"
              label={t("m63.raise.subject")}
              value={draft.subject}
              required
              maxLength={200}
              disabled={busy}
              onChange={(event) => update({ subject: event.target.value })}
            />
            <Textarea
              label={t("m63.raise.body")}
              value={draft.body}
              required
              maxLength={8000}
              disabled={busy}
              onChange={(event) => update({ body: event.target.value })}
            />
            {draft.kind === "grievance" && (
              <label className="flex min-h-11 items-center gap-2 text-text-primary">
                <input
                  type="checkbox"
                  checked={draft.anonymous}
                  disabled={busy}
                  onChange={(event) => update({ anonymous: event.target.checked })}
                />
                {t("m63.raise.anonymous")}
              </label>
            )}
            {draft.kind === "grievance" && !online && (
              <p role="status" className="text-body-sm text-text-secondary">
                {t("m63.action.offline")}
              </p>
            )}
            {error && (
              <p role="alert" className="text-body-sm text-danger-text">
                {t(error)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={busy}
                onClick={() => changeOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" className="min-h-11" disabled={busy || !canSave}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(`m63.raise.${notice}`)}
        </p>
      )}
    </div>
  );
}
