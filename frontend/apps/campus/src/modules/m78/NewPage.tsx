import { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCreateWebPage, useMe } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { PageFields } from "./PageEditor";
import { KIND_KEY, useLanguageName } from "./shared";

const blank = (site: Website.Site): Website.PageCreateInput => ({
  siteId: site.id,
  locale: site.defaultLocale,
  kind: "standard",
  path: "/",
  title: "",
  blocks: [],
  seo: { title: "", description: "", canonicalUrl: null, noIndex: false },
});

/** Makes a draft page; its path, language and kind are fixed from then on (D274). */
export function NewPage({ site }: { readonly site: Website.Site }) {
  const t = useText();
  const languageName = useLanguageName();
  const action = useOnlineAction();
  const create = useCreateWebPage();
  const [form, setForm] = useState(() => blank(site));
  const input = Website.PageCreateInputSchema.safeParse(form).data;
  const may = useMe().data?.permissions.includes("m78.website.manage") ?? false;
  if (!may) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m78.edit.new")}
        confirmLabel={t("m78.edit.save")}
        title={t("m78.edit.new")}
        description={t("m78.edit.newBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(blank(site))}
        onConfirm={async () =>
          input !== undefined && action.run(() => create.mutateAsync(input), "m78.edit.saved")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          <Select
            label={t("m78.edit.kind")}
            options={Website.PageSchema.shape.kind.options.map((value) => ({
              value,
              label: t(KIND_KEY[value]),
            }))}
            value={form.kind}
            onChange={(event) =>
              setForm({ ...form, kind: Website.PageSchema.shape.kind.parse(event.target.value) })
            }
          />
          {form.kind === "admissions_landing" && (
            <p className="text-body-sm text-text-secondary">{t("m78.edit.formAdded")}</p>
          )}
          <Select
            label={t("m78.edit.language")}
            options={site.locales.map((value) => ({ value, label: languageName(value) }))}
            value={form.locale}
            onChange={(event) =>
              setForm({
                ...form,
                locale: site.locales.find((x) => x === event.target.value) ?? form.locale,
              })
            }
          />
          <Input
            label={t("m78.draft.path")}
            className="min-h-11"
            dir="ltr"
            maxLength={200}
            value={form.path}
            onChange={(event) => setForm({ ...form, path: event.target.value.trim() })}
          />
          <PageFields
            content={form}
            locale={form.locale}
            action={action}
            onChange={(content) => setForm({ ...form, ...content })}
          />
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}
