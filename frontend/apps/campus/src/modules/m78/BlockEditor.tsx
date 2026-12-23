import type { Website } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { Button, Input, Select, Textarea } from "@nexus/ui-core";

type Block = Website.Block;
const MOST_BLOCKS = 100;

const TYPE_KEY = {
  heading: "m78.blockType.heading",
  text: "m78.blockType.text",
  image: "m78.blockType.image",
  link: "m78.blockType.link",
  enquiry_form: "m78.blockType.enquiryForm",
  contact: "m78.blockType.contact",
} as const satisfies Readonly<Record<Block["type"], MessageKey>>;

/** What a person can add; a picture comes with the file step, a form from the server (D274). */
const NEW: readonly { readonly type: Block["type"]; readonly make: (id: string) => Block }[] = [
  { type: "heading", make: (id) => ({ id, type: "heading", text: "", level: 2 }) },
  { type: "text", make: (id) => ({ id, type: "text", markdown: "" }) },
  { type: "link", make: (id) => ({ id, type: "link", label: "", href: "" }) },
  {
    type: "contact",
    make: (id) => ({ id, type: "contact", email: null, phone: null, address: null }),
  },
];

/** The blocks of a page in order: write, move, remove and add. */
export function BlockEditor({
  blocks,
  locale,
  onChange,
}: {
  readonly blocks: readonly Block[];
  readonly locale: string;
  readonly onChange: (blocks: Block[]) => void;
}) {
  const t = useText();
  const move = (from: number, to: number) => {
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {blocks.map((block, at) => (
        <fieldset key={block.id} className="space-y-2 rounded-md border border-border-default p-3">
          <legend className="px-1 font-semibold">
            {t("m78.edit.part", { number: String(at + 1), type: t(TYPE_KEY[block.type]) })}
          </legend>
          <BlockFields
            block={block}
            locale={locale}
            onChange={(next) => onChange(blocks.map((old) => (old.id === next.id ? next : old)))}
          />
          <div className="flex flex-wrap gap-2">
            <Small disabled={at === 0} onClick={() => move(at, at - 1)}>
              {t("m78.edit.up")}
            </Small>
            <Small disabled={at === blocks.length - 1} onClick={() => move(at, at + 1)}>
              {t("m78.edit.down")}
            </Small>
            {block.type !== "enquiry_form" && (
              <Small onClick={() => onChange(blocks.filter((old) => old.id !== block.id))}>
                {t("m78.edit.remove")}
              </Small>
            )}
          </div>
        </fieldset>
      ))}
      {blocks.length < MOST_BLOCKS && (
        <div role="group" aria-label={t("m78.edit.add")} className="space-y-2">
          <p className="font-semibold">{t("m78.edit.add")}</p>
          <div className="flex flex-wrap gap-2">
            {NEW.map(({ type, make }) => (
              <Small
                key={type}
                onClick={() => onChange([...blocks, make(`block-${crypto.randomUUID()}`)])}
              >
                {t(TYPE_KEY[type])}
              </Small>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Small(props: {
  readonly children: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return <Button type="button" variant="secondary" size="sm" className="min-h-11" {...props} />;
}

function BlockFields({
  block,
  locale,
  onChange,
}: {
  readonly block: Block;
  readonly locale: string;
  readonly onChange: (block: Block) => void;
}) {
  const t = useText();
  switch (block.type) {
    case "heading":
      return (
        <>
          <Input
            label={t("m78.edit.headingText")}
            className="min-h-11"
            lang={locale}
            maxLength={200}
            value={block.text}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
          />
          <Select
            label={t("m78.edit.headingSize")}
            options={[
              { value: "2", label: t("m78.edit.headingLarge") },
              { value: "3", label: t("m78.edit.headingSmall") },
            ]}
            value={String(block.level)}
            onChange={(event) => onChange({ ...block, level: event.target.value === "3" ? 3 : 2 })}
          />
        </>
      );
    case "text":
      return (
        <Textarea
          label={t("m78.edit.text")}
          lang={locale}
          rows={5}
          maxLength={5000}
          value={block.markdown}
          onChange={(event) => onChange({ ...block, markdown: event.target.value })}
        />
      );
    case "image":
      return (
        <Input
          label={t("m78.edit.imageText")}
          className="min-h-11"
          lang={locale}
          maxLength={300}
          value={block.alt}
          onChange={(event) => onChange({ ...block, alt: event.target.value })}
        />
      );
    case "link":
      return (
        <>
          <Input
            label={t("m78.edit.linkText")}
            className="min-h-11"
            lang={locale}
            maxLength={100}
            value={block.label}
            onChange={(event) => onChange({ ...block, label: event.target.value })}
          />
          <Input
            label={t("m78.edit.linkAddress")}
            className="min-h-11"
            dir="ltr"
            maxLength={2048}
            value={block.href}
            onChange={(event) => onChange({ ...block, href: event.target.value.trim() })}
          />
        </>
      );
    case "enquiry_form":
      return <p className="text-text-secondary">{t("m78.edit.formStays")}</p>;
    case "contact":
      return (
        <>
          <Input
            type="email"
            label={t("m78.edit.email")}
            className="min-h-11"
            value={block.email ?? ""}
            onChange={(event) => onChange({ ...block, email: event.target.value.trim() || null })}
          />
          <Input
            type="tel"
            label={t("m78.edit.phone")}
            className="min-h-11"
            dir="ltr"
            value={block.phone ?? ""}
            onChange={(event) =>
              onChange({ ...block, phone: event.target.value.replaceAll(/\s/g, "") || null })
            }
          />
          <Textarea
            label={t("m78.edit.postal")}
            lang={locale}
            maxLength={500}
            value={block.address ?? ""}
            onChange={(event) => onChange({ ...block, address: event.target.value || null })}
          />
        </>
      );
  }
}
