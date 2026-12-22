import { describe, expect, it } from "vitest";
import {
  PageDraftSuggestionSchema,
  PageSchema,
  SitePagesSchema,
  SiteSchema,
} from "../../../contracts/src/website";
import { INSTITUTION, TENANT, THEME } from "./ids";
import { WEB_BLOCK, WEB_DRAFT, WEB_PAGE, WEB_SITE } from "./ids-stage7-website";
import { PUBLIC_ENQUIRY_FORMS } from "./public-enquiry";
import { GATE_STAFF } from "./visitors-gate";
import { WEB_PAGE_DRAFTS, WEB_PAGES, WEB_SITES } from "./website";

const sets = [
  [SiteSchema, WEB_SITES, WEB_SITE],
  [PageSchema, WEB_PAGES, WEB_PAGE],
  [PageDraftSuggestionSchema, WEB_PAGE_DRAFTS, WEB_DRAFT],
] as const;
const siteOf = (id: string) => WEB_SITES.find((site) => site.id === id)!;
const staffOf: Record<string, readonly string[]> = {
  [TENANT.littleSteps]: [GATE_STAFF.ls],
  [TENANT.riverside]: [GATE_STAFF.rvLead],
  [TENANT.apex]: [GATE_STAFF.ax],
};
const blocks = [
  ...WEB_PAGES.flatMap((page) => page.blocks),
  ...WEB_PAGE_DRAFTS.flatMap((draft) => draft.proposedBlocks),
];

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}
function keys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value) ? [] : Object.keys(value);
  return [...own, ...Object.values(value).flatMap(keys)];
}

describe("M78 website fixtures", () => {
  it("parses every row and uses unique declared ids", () => {
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) expect(schema.safeParse(row).error, row.id).toBeUndefined();
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    for (const site of WEB_SITES) {
      const pages = WEB_PAGES.filter((page) => page.siteId === site.id);
      expect(SitePagesSchema.safeParse({ siteId: site.id, pages }).error, site.id).toBeUndefined();
    }
    expect(blocks.map((block) => block.id).sort()).toEqual(Object.values(WEB_BLOCK).sort());
    expect(new Set(blocks.map((block) => block.id)).size).toBe(blocks.length);
  });

  it("gives each tenant one site with its own institution and theme", () => {
    expect(
      WEB_SITES.map(({ tenantId, institutionId, themeId }) => [tenantId, institutionId, themeId]),
    ).toEqual([
      [TENANT.littleSteps, INSTITUTION.littleSteps, THEME.littleSteps],
      [TENANT.riverside, INSTITUTION.riversideSchool, THEME.riversideSchool],
      [TENANT.northbridge, INSTITUTION.northbridge, THEME.northbridge],
      [TENANT.apex, INSTITUTION.apex, THEME.apex],
      [TENANT.harmony, INSTITUTION.harmony, THEME.harmony],
    ]);
    const domains = WEB_SITES.flatMap((site) => site.customDomain ?? []);
    expect(domains).toHaveLength(1);
    expect(domains[0]).toMatch(/\.example$/);
  });

  it("keeps pages, forms, links and people inside their own site", () => {
    for (const page of WEB_PAGES) {
      const site = siteOf(page.siteId);
      expect(site.locales, page.id).toContain(page.locale);
      if (page.status === "published") {
        expect(site.status, page.id).toBe("published");
        expect(staffOf[site.tenantId], page.id).toContain(page.publishedByStaffProfileId);
        expect(Date.parse(page.publishedAt!)).toBeLessThanOrEqual(Date.parse(page.updatedAt));
      }
      for (const block of page.blocks) {
        if (block.type === "enquiry_form") {
          const form = PUBLIC_ENQUIRY_FORMS.find((row) => row.id === block.enquiryFormId);
          expect(form?.tenantId, block.id).toBe(site.tenantId);
        }
        if (block.type === "image") expect(block.fileId).toMatch(/^fil-m78-/);
        if (block.type !== "link") continue;
        const resolves = block.href.startsWith("/")
          ? WEB_PAGES.some(
              (row) =>
                row.siteId === page.siteId && row.locale === page.locale && row.path === block.href,
            )
          : block.href.startsWith("https://www.example.org/");
        expect(resolves, block.id).toBe(true);
      }
    }
  });

  it("keeps AI drafts in their site and never published by a suggestion", () => {
    for (const draft of WEB_PAGE_DRAFTS) {
      const site = siteOf(draft.siteId);
      expect(draft.tenantId, draft.id).toBe(site.tenantId);
      expect(site.locales, draft.id).toContain(draft.locale);
      const page = WEB_PAGES.find((row) => row.id === draft.pageId);
      if (draft.pageId !== null) {
        expect([page?.siteId, page?.locale], draft.id).toEqual([draft.siteId, draft.locale]);
      }
      if (draft.decision === "accepted") expect(page?.status, draft.id).not.toBe("published");
      if (draft.decidedByStaffProfileId !== null) {
        expect(staffOf[draft.tenantId], draft.id).toContain(draft.decidedByStaffProfileId);
      }
    }
  });

  it("covers every status, kind, block type, heading level and draft target", () => {
    const covered = (values: readonly unknown[]) => [...new Set(values)].sort();
    expect(covered(WEB_SITES.map((row) => row.status))).toEqual(["draft", "offline", "published"]);
    expect(covered(WEB_PAGES.map((row) => row.status))).toEqual(["archived", "draft", "published"]);
    expect(covered(WEB_PAGES.map((row) => row.kind))).toEqual([
      "admissions_landing",
      "news",
      "standard",
    ]);
    expect(covered(WEB_PAGES.flatMap((row) => row.blocks.map((block) => block.type)))).toEqual([
      "contact",
      "enquiry_form",
      "heading",
      "image",
      "link",
      "text",
    ]);
    expect(
      covered(blocks.flatMap((block) => (block.type === "heading" ? [block.level] : []))),
    ).toEqual([2, 3]);
    expect(covered(WEB_PAGE_DRAFTS.map((row) => row.target))).toEqual([
      "block_copy",
      "page",
      "seo",
    ]);
    expect(covered(WEB_PAGE_DRAFTS.map((row) => row.decision))).toEqual([
      "accepted",
      "dismissed",
      "pending",
    ]);
    expect(WEB_PAGES.filter((row) => row.version === 3)).toHaveLength(1);
    expect(WEB_PAGES.filter((row) => row.seo.noIndex)).toHaveLength(1);
  });

  it("holds public institutional content only", () => {
    const rows = [WEB_SITES, WEB_PAGES, WEB_PAGE_DRAFTS];
    for (const text of strings(rows)) {
      expect(text).not.toMatch(/<[a-z]/i);
      expect(text).not.toMatch(/health|medical|safeguard|allerg|http:\/\//i);
      expect(text).not.toMatch(/\+?\d[\d ()-]{8,}\d(?![\d:T])/);
      if (text.includes("@")) expect(text).toMatch(/@example\.org$/);
    }
    for (const key of ["learnerId", "personId", "guardianId"]) {
      expect(keys(rows)).not.toContain(key);
    }
  });
});
