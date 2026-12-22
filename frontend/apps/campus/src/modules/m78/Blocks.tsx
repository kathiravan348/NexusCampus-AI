import type { Website } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";

/** Page content as plain text in its own language: no markup, no live link, no image or form is loaded. */
export function Blocks({
  blocks,
  locale,
}: {
  readonly blocks: readonly Website.Block[];
  readonly locale: string;
}) {
  return (
    <div lang={locale} dir={getDirection(locale)} className="space-y-2 break-words">
      {blocks.map((block) => (
        <BlockText key={block.id} block={block} />
      ))}
    </div>
  );
}

function BlockText({ block }: { readonly block: Website.Block }) {
  const t = useText();
  switch (block.type) {
    case "heading":
      return <p className="font-semibold text-text-primary">{block.text}</p>;
    case "text":
      return <p className="whitespace-pre-wrap">{block.markdown}</p>;
    case "image":
      return <p className="text-text-secondary">{t("m78.block.image", { text: block.alt })}</p>;
    case "link":
      return (
        <p className="break-all text-text-secondary">
          {t("m78.block.link", { label: block.label, address: block.href })}
        </p>
      );
    case "enquiry_form":
      return <p className="text-text-secondary">{t("m78.block.enquiryForm")}</p>;
    case "contact":
      return (
        <p className="text-text-secondary">
          {[block.email, block.phone, block.address].filter((part) => part !== null).join(" · ")}
        </p>
      );
  }
}

/** Title and description that search engines show. */
export function SearchText({
  seo,
  locale,
}: {
  readonly seo: Website.Seo;
  readonly locale: string;
}) {
  const t = useText();
  return (
    <div className="text-body-sm">
      <p>{t("m78.seo.title")}</p>
      <p lang={locale} dir={getDirection(locale)} className="text-text-secondary">
        {seo.title} — {seo.description}
      </p>
      {seo.noIndex && <p>{t("m78.seo.hidden")}</p>}
    </div>
  );
}
