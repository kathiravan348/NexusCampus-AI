import { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useChangeWebPage, useDiscardWebPage, useMe } from "@nexus/services";
import { Checkbox, Input, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { BlockEditor } from "./BlockEditor";

export type PageContent = Omit<Website.PageChangeInput, "updatedAt">;

/** Title, blocks and search text; a failed save is told here, and what was written stays. */
export function PageFields({
  content,
  locale,
  action,
  onChange,
}: {
  readonly content: PageContent;
  readonly locale: string;
  readonly action: OnlineAction;
  readonly onChange: (content: PageContent) => void;
}) {
  const t = useText();
  const { title, blocks, seo } = content;
  return (
    <>
      <Input
        label={t("m78.edit.title")}
        className="min-h-11"
        lang={locale}
        maxLength={200}
        value={title}
        onChange={(event) => onChange({ ...content, title: event.target.value })}
      />
      <BlockEditor
        blocks={blocks}
        locale={locale}
        onChange={(next) => onChange({ ...content, blocks: next })}
      />
      <Input
        label={t("m78.edit.searchTitle")}
        className="min-h-11"
        lang={locale}
        maxLength={70}
        value={seo.title}
        onChange={(event) => onChange({ ...content, seo: { ...seo, title: event.target.value } })}
      />
      <Textarea
        label={t("m78.edit.searchDescription")}
        lang={locale}
        maxLength={160}
        value={seo.description}
        onChange={(event) =>
          onChange({ ...content, seo: { ...seo, description: event.target.value } })
        }
      />
      <Checkbox
        label={t("m78.edit.searchHide")}
        checked={seo.noIndex}
        onCheckedChange={(on) => onChange({ ...content, seo: { ...seo, noIndex: on === true } })}
      />
      {action.result?.ok === false && <ActionResult action={action} />}
    </>
  );
}

/** Edits a page as a draft, and throws a draft away; only for people who manage the website (D274). */
export function EditPage({
  page,
  hasDraft,
}: {
  readonly page: Website.Page;
  /** Another row is the draft of this page: that one is to be changed. */
  readonly hasDraft: boolean;
}) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeWebPage();
  const discard = useDiscardWebPage();
  const start: PageContent = { title: page.title, blocks: page.blocks, seo: page.seo };
  const [content, setContent] = useState(start);
  const [updatedAt, setUpdatedAt] = useState(page.updatedAt);
  const input = Website.PageChangeInputSchema.safeParse({ ...content, updatedAt }).data;
  const may = useMe().data?.permissions.includes("m78.website.manage") ?? false;
  if (!may) return null;
  if (hasDraft) {
    return <p className="text-body-sm text-text-secondary">{t("m78.edit.hasDraft")}</p>;
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          action={action}
          label={t("m78.edit.button")}
          confirmLabel={t("m78.edit.save")}
          title={t("m78.edit.heading", { title: page.title })}
          description={t("m78.edit.body")}
          ready={input !== undefined}
          keepOnFailure
          onOpen={() => {
            setContent(start);
            setUpdatedAt(page.updatedAt);
          }}
          onConfirm={async () =>
            input !== undefined &&
            action.run(() => change.mutateAsync({ id: page.id, input }), "m78.edit.saved")
          }
        >
          <div className="max-h-96 space-y-3 overflow-y-auto p-1">
            <PageFields
              content={content}
              locale={page.locale}
              action={action}
              onChange={setContent}
            />
          </div>
        </ConfirmButton>
        {page.status === "draft" && (
          <ConfirmButton
            action={action}
            label={t("m78.edit.discard")}
            title={t("m78.edit.discardTitle", { title: page.title })}
            description={t("m78.edit.discardBody")}
            danger
            onConfirm={() => action.run(() => discard.mutateAsync(page.id), "m78.action.saved")}
          />
        )}
      </div>
      <ActionResult action={action} />
    </div>
  );
}
