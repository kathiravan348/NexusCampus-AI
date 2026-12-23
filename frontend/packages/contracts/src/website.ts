import { z } from "zod";
import {
  EmailSchema,
  IdSchema,
  LocaleSchema,
  NameSchema,
  PhoneE164Schema,
  UtcDateTimeSchema,
} from "./common";

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const SlugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export type Slug = z.infer<typeof SlugSchema>;

export const PagePathSchema = z
  .string()
  .max(200)
  .refine((path) => {
    if (path === "/") return true;
    const segments = path.split("/").slice(1);
    return (
      path.startsWith("/") &&
      segments.length >= 1 &&
      segments.length <= 4 &&
      segments.every((segment) => SlugSchema.safeParse(segment).success)
    );
  }, "Expected / or one to four slug segments");
export type PagePath = z.infer<typeof PagePathSchema>;

export const HttpsUrlSchema = z
  .url()
  .max(2048)
  .refine((url) => URL.canParse(url) && new URL(url).protocol === "https:", "HTTPS required")
  .refine(
    (url) => !URL.canParse(url) || (!new URL(url).username && !new URL(url).password),
    "No credentials in the URL",
  );
export type HttpsUrl = z.infer<typeof HttpsUrlSchema>;

const HostNameSchema = z.string().regex(/^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/);

/** One institution site, with its M02 theme and supported languages. */
export const SiteSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    name: NameSchema,
    defaultLocale: LocaleSchema,
    locales: z.array(LocaleSchema).min(1).max(10),
    customDomain: HostNameSchema.nullable(),
    themeId: IdSchema,
    status: z.enum(["draft", "published", "offline"]),
    publishedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((site, ctx) => {
    if (!unique(site.locales)) issue(ctx, "locales", "Locales must be unique");
    if (!site.locales.includes(site.defaultLocale)) {
      issue(ctx, "defaultLocale", "Default locale must be in locales");
    }
    if ((site.status === "published") !== (site.publishedAt !== null)) {
      issue(ctx, "publishedAt", "publishedAt is set iff published");
    }
  });
export type Site = z.infer<typeof SiteSchema>;

/** Institutional public content only. Image and M08 enquiry forms refer to existing ids. */
export const BlockSchema = z.discriminatedUnion("type", [
  z.strictObject({
    id: IdSchema,
    type: z.literal("heading"),
    text: trimmed(200),
    level: z.union([z.literal(2), z.literal(3)]),
  }),
  z.strictObject({
    id: IdSchema,
    type: z.literal("text"),
    markdown: trimmed(5000),
  }),
  z.strictObject({
    id: IdSchema,
    type: z.literal("image"),
    fileId: IdSchema,
    alt: trimmed(300),
  }),
  z.strictObject({
    id: IdSchema,
    type: z.literal("link"),
    label: trimmed(100),
    href: z.union([HttpsUrlSchema, PagePathSchema]),
  }),
  z.strictObject({
    id: IdSchema,
    type: z.literal("enquiry_form"),
    enquiryFormId: IdSchema,
  }),
  z
    .strictObject({
      id: IdSchema,
      type: z.literal("contact"),
      email: EmailSchema.nullable(),
      phone: PhoneE164Schema.nullable(),
      address: trimmed(500).nullable(),
    })
    .refine((block) => block.email !== null || block.phone !== null || block.address !== null, {
      message: "At least one contact field must be set",
    }),
]);
export type Block = z.infer<typeof BlockSchema>;

export const SeoSchema = z.strictObject({
  title: trimmed(70),
  description: trimmed(160),
  canonicalUrl: HttpsUrlSchema.nullable(),
  noIndex: z.boolean(),
});
export type Seo = z.infer<typeof SeoSchema>;

export const PageSchema = z
  .strictObject({
    id: IdSchema,
    siteId: IdSchema,
    locale: LocaleSchema,
    kind: z.enum(["standard", "admissions_landing", "news"]),
    path: PagePathSchema,
    title: trimmed(200),
    blocks: z.array(BlockSchema).max(100),
    seo: SeoSchema,
    status: z.enum(["draft", "published", "archived"]),
    version: z.int().min(1),
    publishedAt: UtcDateTimeSchema.nullable(),
    publishedByStaffProfileId: IdSchema.nullable(),
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((page, ctx) => {
    if (!unique(page.blocks.map((block) => block.id))) {
      issue(ctx, "blocks", "Block ids must be unique");
    }
    const enquiryCount = page.blocks.filter((block) => block.type === "enquiry_form").length;
    if (enquiryCount !== (page.kind === "admissions_landing" ? 1 : 0)) {
      issue(
        ctx,
        "blocks",
        "Admissions landing pages require exactly one enquiry form; others none",
      );
    }
    const published = page.status === "published";
    if (published !== (page.publishedAt !== null)) {
      issue(ctx, "publishedAt", "publishedAt is set iff published");
    }
    if (published !== (page.publishedByStaffProfileId !== null)) {
      issue(ctx, "publishedByStaffProfileId", "Publisher is set iff published");
    }
  });
export type Page = z.infer<typeof PageSchema>;

/** Per language and path at most one published page and one draft, which is its next version (D273). */
export const SitePagesSchema = z
  .strictObject({
    siteId: IdSchema,
    pages: z.array(PageSchema).max(500),
  })
  .superRefine((list, ctx) => {
    const live = list.pages.filter((page) => page.status !== "archived");
    if (!unique(live.map((page) => `${page.status}:${page.locale}:${page.path}`))) {
      issue(ctx, "pages", "One published page and one draft per locale and path");
    }
  });
export type SitePages = z.infer<typeof SitePagesSchema>;

/**
 * AI drafts use the institution's own public content and the prompt only, never learner,
 * staff or guardian records. Accepting creates a draft page version; a person publishes it.
 */
export const PageDraftSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    siteId: IdSchema,
    pageId: IdSchema.nullable(),
    locale: LocaleSchema,
    target: z.enum(["page", "block_copy", "seo"]),
    proposedTitle: trimmed(200).nullable(),
    proposedBlocks: z.array(BlockSchema).max(50),
    proposedSeo: SeoSchema.nullable(),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: z.enum(["pending", "accepted", "dismissed"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((suggestion, ctx) => {
    const decided = suggestion.decision !== "pending";
    if (
      decided !== (suggestion.decidedByStaffProfileId !== null) ||
      decided !== (suggestion.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "Decider and decidedAt are set iff decided");
    }
    if (suggestion.decidedAt !== null && at(suggestion.decidedAt) < at(suggestion.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
    if (suggestion.target === "seo" && suggestion.proposedSeo === null) {
      issue(ctx, "proposedSeo", "SEO suggestions require proposed SEO");
    }
    if (suggestion.target !== "seo" && suggestion.proposedBlocks.length === 0) {
      issue(ctx, "proposedBlocks", "Page and block copy suggestions require proposed blocks");
    }
  });
export type PageDraftSuggestion = z.infer<typeof PageDraftSuggestionSchema>;

/** Puts a site online or takes it offline (D273). */
export const SiteStatusInputSchema = z.strictObject({ status: z.enum(["published", "offline"]) });
export type SiteStatusInput = z.infer<typeof SiteStatusInputSchema>;

/** The site's own host name, or none; it works once its owner has proved it is theirs (build step). */
export const SiteDomainInputSchema = z.strictObject({ customDomain: HostNameSchema.nullable() });
export type SiteDomainInput = z.infer<typeof SiteDomainInputSchema>;

/** A person's decision on an AI draft; a new page needs the path that person chose. */
export const PageDraftDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("accepted"), path: PagePathSchema.optional() }),
  z.strictObject({ decision: z.literal("dismissed") }),
]);
export type PageDraftDecisionInput = z.infer<typeof PageDraftDecisionInputSchema>;

const WrittenBlocksSchema = z
  .array(BlockSchema)
  .max(100)
  .refine((blocks) => unique(blocks.map(({ id }) => id)), "Block ids must be unique");

/** A new page, always a draft. The server adds the enquiry form of an admissions page (D274). */
export const PageCreateInputSchema = z.strictObject({
  siteId: IdSchema,
  locale: LocaleSchema,
  kind: PageSchema.shape.kind,
  path: PagePathSchema,
  title: trimmed(200),
  blocks: WrittenBlocksSchema,
  seo: SeoSchema,
});
export type PageCreateInput = z.infer<typeof PageCreateInputSchema>;

/** A page's new content; `updatedAt` names the state it was written from. */
export const PageChangeInputSchema = z.strictObject({
  updatedAt: UtcDateTimeSchema,
  title: trimmed(200),
  blocks: WrittenBlocksSchema,
  seo: SeoSchema,
});
export type PageChangeInput = z.infer<typeof PageChangeInputSchema>;
