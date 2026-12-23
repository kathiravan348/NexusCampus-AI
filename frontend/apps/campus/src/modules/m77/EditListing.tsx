import {
  MobileAppStoreListingInputSchema,
  type MobileAppStoreListing,
  type MobileAppStoreListingInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useChangeStoreListing, useMe } from "@nexus/services";
import { Input, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

const textsOf = (row: MobileAppStoreListing): MobileAppStoreListingInput => ({
  title: row.title,
  shortDescription: row.shortDescription,
  description: row.description,
  privacyPolicyUrl: row.privacyPolicyUrl,
  supportUrl: row.supportUrl,
});

/** Changes the texts of one store page; stores show them with the next release (D275). */
export function EditListing({ row }: { readonly row: MobileAppStoreListing }) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeStoreListing();
  const [form, setForm] = useState(() => textsOf(row));
  const input = MobileAppStoreListingInputSchema.safeParse(form).data;
  const may = useMe().data?.permissions.includes("m77.apps.manage") ?? false;
  if (!may) return null;
  const set = (field: keyof MobileAppStoreListingInput) => (event: { target: { value: string } }) =>
    setForm({ ...form, [field]: event.target.value });
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m77.listing.edit")}
        confirmLabel={t("common.save")}
        title={t("m77.listing.edit")}
        description={t("m77.listing.editBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(textsOf(row))}
        onConfirm={async () =>
          input !== undefined &&
          action.run(() => change.mutateAsync({ id: row.id, input }), "m77.action.saved")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          <Input
            label={t("m77.listing.title")}
            className="min-h-11"
            lang={row.locale}
            maxLength={30}
            value={form.title}
            onChange={set("title")}
          />
          <Input
            label={t("m77.listing.short")}
            className="min-h-11"
            lang={row.locale}
            maxLength={80}
            value={form.shortDescription}
            onChange={set("shortDescription")}
          />
          <Textarea
            label={t("m77.listing.long")}
            lang={row.locale}
            rows={5}
            maxLength={4000}
            value={form.description}
            onChange={set("description")}
          />
          <Input
            type="url"
            label={t("m77.listing.privacyField")}
            className="min-h-11"
            dir="ltr"
            value={form.privacyPolicyUrl}
            onChange={set("privacyPolicyUrl")}
          />
          <Input
            type="url"
            label={t("m77.listing.supportField")}
            className="min-h-11"
            dir="ltr"
            value={form.supportUrl}
            onChange={set("supportUrl")}
          />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}
