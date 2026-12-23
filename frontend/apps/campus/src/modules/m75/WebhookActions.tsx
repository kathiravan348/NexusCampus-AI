import {
  WEBHOOK_EVENT_TYPES,
  WebhookInputSchema,
  type WebhookEventType,
  type WebhookInput,
  type WebhookSubscription,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCreateWebhook,
  useDeleteWebhook,
  useRotateWebhookSecret,
  useSetWebhookStatus,
} from "@nexus/services";
import { Checkbox, Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { SecretDialog, type IssuedSecret } from "./SecretDialog";

const EVENT_KEY = {
  "m02.user.invited": "m75.event.userInvited",
  "m17.roll.marked": "m75.event.rollMarked",
} as const satisfies Readonly<Record<WebhookEventType, MessageKey>>;

const EMPTY: WebhookInput = { url: "", eventTypes: [] };

/** Makes a webhook and shows its signing secret once (D270). */
export function NewWebhook() {
  const t = useText();
  const action = useOnlineAction();
  const create = useCreateWebhook();
  const [form, setForm] = useState(EMPTY);
  const [issued, setIssued] = useState<IssuedSecret | null>(null);
  const input = WebhookInputSchema.safeParse(form).data;
  const wrongUrl =
    form.url.trim() !== "" && !WebhookInputSchema.shape.url.safeParse(form.url).success;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m75.webhook.new")}
        title={t("m75.webhook.new")}
        description={t("m75.webhook.newBody")}
        ready={input !== undefined}
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined &&
          action.run(async () => {
            setIssued(await create.mutateAsync(input));
            create.reset();
            setForm(EMPTY);
          }, "m75.webhook.made")
        }
      >
        <div className="space-y-3">
          <Input
            label={t("m75.webhook.address")}
            description={t("m75.webhook.addressHint")}
            className="min-h-11"
            inputMode="url"
            autoComplete="off"
            maxLength={2048}
            value={form.url}
            onChange={(event) => setForm({ ...form, url: event.target.value })}
            {...(wrongUrl ? { error: t("m75.webhook.wrongAddress") } : {})}
          />
          <fieldset className="space-y-2">
            <legend className="font-semibold">{t("m75.webhook.when")}</legend>
            {WEBHOOK_EVENT_TYPES.map((type) => (
              <Checkbox
                key={type}
                label={t(EVENT_KEY[type])}
                checked={form.eventTypes.includes(type)}
                onCheckedChange={(on) =>
                  setForm({
                    ...form,
                    eventTypes: WEBHOOK_EVENT_TYPES.filter((x) =>
                      x === type ? on === true : form.eventTypes.includes(x),
                    ),
                  })
                }
              />
            ))}
          </fieldset>
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

/** New signing secret, pause or resume, and delete. */
export function WebhookActions({ row }: { readonly row: WebhookSubscription }) {
  const t = useText();
  const action = useOnlineAction();
  const rotate = useRotateWebhookSecret();
  const change = useSetWebhookStatus();
  const remove = useDeleteWebhook();
  const [issued, setIssued] = useState<IssuedSecret | null>(null);
  const paused = row.status !== "active";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          action={action}
          label={t("m75.secret.new")}
          title={t("m75.secret.newTitle")}
          description={t("m75.secret.newBody")}
          onConfirm={() =>
            action.run(async () => {
              setIssued(await rotate.mutateAsync(row.id));
              rotate.reset();
            }, "m75.secret.made")
          }
        />
        <ConfirmButton
          action={action}
          label={t(paused ? "m75.action.resume" : "m75.action.pause")}
          title={t(paused ? "m75.webhook.resumeTitle" : "m75.webhook.pauseTitle")}
          description={t(paused ? "m75.webhook.resumeBody" : "m75.webhook.pauseBody")}
          onConfirm={() =>
            action.run(
              () =>
                change.mutateAsync({ id: row.id, input: { status: paused ? "active" : "paused" } }),
              "m75.action.saved",
            )
          }
        />
        <ConfirmButton
          action={action}
          label={t("m75.webhook.delete")}
          title={t("m75.webhook.deleteTitle")}
          description={t("m75.webhook.deleteBody")}
          danger
          onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m75.action.saved")}
        />
      </div>
      <ActionResult action={action} />
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}
