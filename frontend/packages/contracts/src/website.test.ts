import { describe, expect, it } from "vitest";
import {
  BlockSchema,
  HttpsUrlSchema,
  PageDraftSuggestionSchema,
  PagePathSchema,
  PageSchema,
  SeoSchema,
  SitePagesSchema,
  SiteSchema,
  SlugSchema,
} from "./website";

const createdAt = "2026-12-01T09:00:00Z";
const later = "2026-12-01T10:00:00Z";
const earlier = "2026-12-01T08:00:00Z";
const site = {
  id: "site-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  name: "Demo Academy",
  defaultLocale: "en",
  locales: ["en", "ta"],
  customDomain: "academy.example.test",
  themeId: "theme-1",
  status: "published",
  publishedAt: later,
  createdAt,
};
const heading = { id: "block-1", type: "heading", text: "Welcome", level: 2 };
const image = { id: "block-3", type: "image", fileId: "file-1", alt: "School building" };
const contact = {
  id: "block-6",
  type: "contact",
  email: "admissions@example.test",
  phone: "+919876543210",
  address: "Academy campus",
};
const enquiry = { id: "block-7", type: "enquiry_form", enquiryFormId: "form-1" };
const blocks = [
  heading,
  { id: "block-2", type: "text", markdown: "Explore our programmes." },
  image,
  { id: "block-4", type: "link", label: "Admissions", href: "/admissions" },
  { id: "block-5", type: "link", label: "Website", href: "https://example.test/" },
  contact,
];
const seo = {
  title: "Demo Academy",
  description: "Explore our institution.",
  canonicalUrl: "https://academy.example.test/",
  noIndex: false,
};
const page = {
  id: "page-1",
  siteId: site.id,
  locale: "en",
  kind: "standard",
  path: "/",
  title: "Welcome",
  blocks,
  seo,
  status: "published",
  version: 1,
  publishedAt: later,
  publishedByStaffProfileId: "staff-1",
  updatedAt: later,
};
const landing = {
  ...page,
  id: "page-2",
  path: "/admissions",
  kind: "admissions_landing",
  blocks: [...blocks, enquiry],
};
const suggestion = {
  id: "suggestion-1",
  tenantId: site.tenantId,
  siteId: site.id,
  pageId: null,
  locale: "en",
  target: "page",
  proposedTitle: "Welcome",
  proposedBlocks: [heading],
  proposedSeo: seo,
  reasons: ["Introduce the institution"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt,
};
const accepted = {
  ...suggestion,
  decision: "accepted",
  decidedByStaffProfileId: "staff-1",
  decidedAt: later,
};

describe("Website addresses", () => {
  it.each(["a", "about-us", "a1", "a".repeat(80)])("accepts slug %s", (value) => {
    expect(SlugSchema.parse(value)).toBe(value);
  });
  it.each(["", "A", "-a", "a-", "a--b", "a_b", "a".repeat(81)])("rejects slug %s", (value) =>
    expect(SlugSchema.safeParse(value).success).toBe(false),
  );
  it.each(["/", "/a", "/about-us/news/2026/latest"])("accepts path %s", (value) => {
    expect(PagePathSchema.parse(value)).toBe(value);
  });
  it.each([
    "/a/",
    "/A",
    "a",
    "//a",
    "/a/b/c/d/e",
    "/a?b",
    "/a#b",
    "/a/../b",
    "/" + "a".repeat(81),
    "/" + "a".repeat(80) + "/" + "b".repeat(80) + "/" + "c".repeat(40),
  ])("rejects path %s", (value) => {
    expect(PagePathSchema.safeParse(value).success).toBe(false);
  });
  it.each([
    "http://example.test",
    "https://user:pass@example.test",
    "https://user@example.test",
    "https://:pass@example.test",
    "invalid",
  ])("rejects URL %s", (value) => {
    expect(HttpsUrlSchema.safeParse(value).success).toBe(false);
  });
});

describe("Sites", () => {
  it.each([
    site,
    { ...site, status: "draft", publishedAt: null, customDomain: null },
    { ...site, status: "offline", publishedAt: null },
  ])("accepts site states", (value) => expect(SiteSchema.parse(value)).toEqual(value));
  it.each([
    { extra: true },
    { defaultLocale: "hi" },
    { locales: ["en", "en"] },
    { locales: [] },
    { customDomain: "Academy.example.test" },
    { customDomain: "https://academy.example.test" },
    { publishedAt: null },
    { status: "offline" },
  ])("rejects invalid site (%j)", (changes) => {
    expect(SiteSchema.safeParse({ ...site, ...changes }).success).toBe(false);
  });
});

describe("Blocks and SEO", () => {
  it.each([...blocks, enquiry])("accepts %j", (value) => {
    expect(BlockSchema.parse(value)).toEqual(value);
  });
  it("accepts one institutional contact field", () => {
    const value = { ...contact, phone: null, address: null };
    expect(BlockSchema.parse(value)).toEqual(value);
  });
  it.each([
    { ...heading, learnerId: "learner-1" },
    { ...heading, level: 1 },
    { ...image, alt: undefined },
    { ...image, alt: " " },
    { ...contact, email: null, phone: null, address: null },
    { ...enquiry, form: {} },
    { id: "link-1", type: "link", label: "External", href: "http://example.test" },
    { id: "link-1", type: "link", label: "External", href: "https://u:p@example.test" },
  ])("rejects invalid block (%j)", (value) => {
    expect(BlockSchema.safeParse(value).success).toBe(false);
  });
  it.each([
    { title: "a".repeat(71) },
    { description: "a".repeat(161) },
    { canonicalUrl: "http://example.test" },
    { extra: true },
  ])("rejects invalid SEO (%j)", (changes) => {
    expect(SeoSchema.safeParse({ ...seo, ...changes }).success).toBe(false);
  });
});

describe("Pages", () => {
  it.each([
    page,
    landing,
    {
      ...page,
      kind: "news",
      status: "archived",
      publishedAt: null,
      publishedByStaffProfileId: null,
    },
    { ...page, status: "draft", publishedAt: null, publishedByStaffProfileId: null, blocks: [] },
  ])("accepts pages", (value) => expect(PageSchema.parse(value)).toEqual(value));
  it.each([
    { extra: true },
    { blocks: [heading, heading] },
    { blocks: [enquiry] },
    { kind: "news", blocks: [enquiry] },
    { kind: "admissions_landing", blocks: [] },
    { kind: "admissions_landing", blocks: [enquiry, { ...enquiry, id: "block-8" }] },
    { publishedAt: null },
    { publishedByStaffProfileId: null },
    { status: "draft" },
    { version: 0 },
  ])("rejects invalid page (%j)", (changes) => {
    expect(PageSchema.safeParse({ ...page, ...changes }).success).toBe(false);
  });
  it("accepts three pages including the same path in different locales", () => {
    const value = {
      siteId: site.id,
      pages: [page, landing, { ...page, id: "page-3", locale: "ta" }],
    };
    expect(SitePagesSchema.parse(value)).toEqual(value);
  });
  it("accepts a draft and older versions beside the published page", () => {
    const quiet = { publishedAt: null, publishedByStaffProfileId: null };
    const old = { ...page, ...quiet, status: "archived" };
    const draft = { ...page, ...quiet, id: "page-3", status: "draft", version: 2 };
    const pages = [page, draft, { ...old, id: "page-4" }, { ...old, id: "page-5" }];
    expect(SitePagesSchema.safeParse({ siteId: site.id, pages }).success).toBe(true);
    const twice = [...pages, { ...draft, id: "page-6" }];
    expect(SitePagesSchema.safeParse({ siteId: site.id, pages: twice }).success).toBe(false);
  });
  it("rejects duplicate locale and path", () => {
    expect(
      SitePagesSchema.safeParse({ siteId: site.id, pages: [page, { ...page, id: "page-3" }] })
        .success,
    ).toBe(false);
  });
});

describe("Page draft suggestions", () => {
  it.each([
    suggestion,
    accepted,
    { ...accepted, decision: "dismissed" },
    { ...suggestion, target: "block_copy", pageId: page.id },
    { ...suggestion, target: "seo", pageId: page.id, proposedBlocks: [] },
  ])("accepts suggestions", (value) => {
    expect(PageDraftSuggestionSchema.parse(value)).toEqual(value);
  });
  it.each([
    { extra: true },
    { decision: "accepted", decidedByStaffProfileId: "staff-1" },
    { decision: "accepted", decidedAt: later },
    { decidedAt: later },
    { decidedByStaffProfileId: "staff-1" },
    { decision: "accepted", decidedByStaffProfileId: "staff-1", decidedAt: earlier },
    { target: "seo", proposedSeo: null },
    { target: "page", proposedBlocks: [] },
    { target: "block_copy", proposedBlocks: [] },
    { reasons: [] },
  ])("rejects invalid suggestions (%j)", (changes) => {
    expect(PageDraftSuggestionSchema.safeParse({ ...suggestion, ...changes }).success).toBe(false);
  });
});
