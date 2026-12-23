import {
  ApiClientInputSchema,
  type ApiClient,
  type ApiClientInput,
  type Permission,
} from "@nexus/contracts";
import { isKnownMessageKey, useText } from "@nexus/i18n";
import {
  useApiClientScopes,
  useCreateApiClient,
  useRotateApiClientSecret,
  useSetApiClientStatus,
} from "@nexus/services";
import { Checkbox, Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";
import { SecretDialog, type IssuedSecret } from "./SecretDialog";

const EMPTY: ApiClientInput = { name: "", scopes: [], rateLimitPerMinute: 60 };

/** Makes an API client with chosen rights, and shows its secret once (D270). */
export function NewApiClient() {
  const t = useText();
  const action = useOnlineAction();
  const create = useCreateApiClient();
  const [open, setOpen] = useState(false);
  const scopes = useApiClientScopes(open);
  const [form, setForm] = useState(EMPTY);
  const [issued, setIssued] = useState<IssuedSecret | null>(null);
  const input = ApiClientInputSchema.safeParse(form).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m75.client.new")}
        title={t("m75.client.new")}
        description={t("m75.client.newBody")}
        ready={input !== undefined}
        onOpen={() => {
          setForm(EMPTY);
          setOpen(true);
        }}
        onConfirm={async () =>
          input !== undefined &&
          action.run(async () => {
            setIssued(await create.mutateAsync(input));
            create.reset();
          }, "m75.client.made")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          <Input
            label={t("m75.client.name")}
            className="min-h-11"
            maxLength={200}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            type="number"
            min={10}
            max={6000}
            label={t("m75.client.limitField")}
            className="min-h-11"
            value={String(form.rateLimitPerMinute)}
            onChange={(event) =>
              setForm({ ...form, rateLimitPerMinute: Number(event.target.value) })
            }
          />
          {scopes.data ? (
            <Scopes
              rows={scopes.data}
              chosen={form.scopes}
              onChange={(next) => setForm({ ...form, scopes: next })}
            />
          ) : (
            <TimeQueryState query={scopes} />
          )}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

/** The rights to tick, narrowed by a search; what is ticked stays ticked while it is out of sight. */
function Scopes({
  rows,
  chosen,
  onChange,
}: {
  readonly rows: readonly Permission[];
  readonly chosen: readonly string[];
  readonly onChange: (chosen: string[]) => void;
}) {
  const t = useText();
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const named = rows.map(({ code, descriptionKey }) => ({
    code,
    label: isKnownMessageKey(descriptionKey) ? `${t(descriptionKey)} (${code})` : code,
  }));
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">
        {t("m75.client.scopesField", { count: String(chosen.length) })}
      </legend>
      <Input
        type="search"
        label={t("m75.client.search")}
        className="min-h-11"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {named
        .filter(({ label }) => label.toLowerCase().includes(wanted))
        .map(({ code, label }) => (
          <Checkbox
            key={code}
            label={label}
            checked={chosen.includes(code)}
            onCheckedChange={(on) =>
              onChange(on === true ? [...chosen, code] : chosen.filter((x) => x !== code))
            }
          />
        ))}
    </fieldset>
  );
}

/** New secret, pause or resume, and revoke; a revoked client has none of them. */
export function ApiClientActions({ row }: { readonly row: ApiClient }) {
  const t = useText();
  const action = useOnlineAction();
  const rotate = useRotateApiClientSecret();
  const change = useSetApiClientStatus();
  const [issued, setIssued] = useState<IssuedSecret | null>(null);
  const set = (status: ApiClient["status"]) => () =>
    action.run(() => change.mutateAsync({ id: row.id, input: { status } }), "m75.action.saved");
  return (
    <div className="space-y-2">
      {row.status !== "revoked" && (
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
          {row.status === "active" ? (
            <ConfirmButton
              action={action}
              label={t("m75.action.pause")}
              title={t("m75.client.pauseTitle")}
              description={t("m75.client.pauseBody")}
              onConfirm={set("suspended")}
            />
          ) : (
            <ConfirmButton
              action={action}
              label={t("m75.action.resume")}
              title={t("m75.client.resumeTitle")}
              description={t("m75.client.resumeBody")}
              onConfirm={set("active")}
            />
          )}
          <ConfirmButton
            action={action}
            label={t("m75.client.revoke")}
            title={t("m75.client.revokeTitle")}
            description={t("m75.client.revokeBody")}
            danger
            onConfirm={set("revoked")}
          />
        </div>
      )}
      <ActionResult action={action} />
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}
