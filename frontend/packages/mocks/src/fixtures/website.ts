import type { Block, Page, PageDraftSuggestion, Seo, Site } from "../../../contracts/src/website";
import { INSTITUTION, TENANT, THEME } from "./ids";
import { WEB_BLOCK as B, WEB_DRAFT, WEB_PAGE, WEB_SITE } from "./ids-stage7-website";
import { PUBLIC_ENQUIRY_FORM } from "./public-enquiry";
import { GATE_STAFF } from "./visitors-gate";

const createdAt = "2026-12-14T09:00:00Z";
const sitePublishedAt = "2026-12-15T09:00:00Z";
const pagePublishedAt = "2026-12-16T09:00:00Z";
const updatedAt = "2026-12-17T09:00:00Z";
const suggestedAt = "2026-12-18T09:00:00Z";
const decidedAt = "2026-12-19T09:00:00Z";

/** A site with its tenant's own institution and theme; `publishedAt` follows the status. */
const site = (
  key: keyof typeof WEB_SITE,
  tenantId: string,
  name: string,
  locales: [Site["defaultLocale"], ...Site["locales"]],
  status: Site["status"],
  customDomain: string | null = null,
): Site => ({
  id: WEB_SITE[key],
  tenantId,
  institutionId: INSTITUTION[key],
  name,
  defaultLocale: locales[0],
  locales,
  customDomain,
  themeId: THEME[key],
  status,
  publishedAt: status === "published" ? sitePublishedAt : null,
  createdAt,
});

const { littleSteps, riverside, northbridge, apex, harmony } = TENANT;
export const WEB_SITES: readonly Site[] = [
  site("littleSteps", littleSteps, "Little Steps website", ["en-IN"], "published"),
  site(
    "riversideSchool",
    riverside,
    "Riverside school website",
    ["hi-IN", "en-IN"],
    "published",
    "www.riverside.example",
  ),
  site("northbridge", northbridge, "Northbridge website", ["en-US"], "draft"),
  site("apex", apex, "Apex website", ["ta-IN", "en-IN"], "published"),
  site("harmony", harmony, "Harmony website", ["en-SG"], "offline"),
];

const seo = (title: string, description: string, noIndex = false): Seo => ({
  title,
  description,
  canonicalUrl: null,
  noIndex,
});

/** Publication fields: a named person published the page, or nobody did. */
const publishedBy = (staffProfileId: string, version = 1) =>
  ({
    version,
    status: "published",
    publishedAt: pagePublishedAt,
    publishedByStaffProfileId: staffProfileId,
    updatedAt,
  }) as const;
const unpublished = (status: "draft" | "archived", version = 1) =>
  ({ version, status, publishedAt: null, publishedByStaffProfileId: null, updatedAt }) as const;

const text = (id: string, markdown: string): Block => ({ id, type: "text", markdown });
const image = (id: string, fileId: string, alt: string): Block => ({
  id,
  type: "image",
  fileId,
  alt,
});
const enquiry = (id: string, enquiryFormId: string): Block => ({
  id,
  type: "enquiry_form",
  enquiryFormId,
});
const rvEn = { siteId: WEB_SITE.riversideSchool, locale: "en-IN" } as const;
const lsEn = { siteId: WEB_SITE.littleSteps, locale: "en-IN" } as const;
const axTa = { siteId: WEB_SITE.apex, locale: "ta-IN" } as const;

export const WEB_PAGES: readonly Page[] = [
  {
    id: WEB_PAGE.rvHomeHi,
    siteId: WEB_SITE.riversideSchool,
    locale: "hi-IN",
    kind: "standard",
    path: "/",
    title: "हमारे विद्यालय में आपका स्वागत है",
    blocks: [
      { id: B.rvHomeHiHeading, type: "heading", text: "साथ सीखें, साथ बढ़ें", level: 2 },
      text(B.rvHomeHiText, "- पुस्तकालय\n- विज्ञान प्रयोगशाला\n- खेल का मैदान"),
    ],
    seo: seo("हमारा विद्यालय", "विद्यालय और उसकी सुविधाओं का परिचय।"),
    ...publishedBy(GATE_STAFF.rvLead, 3),
  },
  {
    id: WEB_PAGE.rvHomeEn,
    ...rvEn,
    kind: "standard",
    path: "/",
    title: "Welcome to our school",
    blocks: [
      { id: B.rvHomeEnHeading, type: "heading", text: "Learn and grow together", level: 2 },
      text(B.rvHomeEnText, "- Library\n- Science laboratory\n- Playing field"),
      image(B.rvHomeEnImage, "fil-m78-rv-building", "The main school building beside a lawn"),
      { id: B.rvHomeEnLink, type: "link", label: "Admissions", href: "/admissions" },
    ],
    seo: seo("Our school", "An introduction to the school and its facilities."),
    ...publishedBy(GATE_STAFF.rvLead),
  },
  {
    id: WEB_PAGE.rvAdmissions,
    ...rvEn,
    kind: "admissions_landing",
    path: "/admissions",
    title: "Admissions",
    blocks: [
      { id: B.rvAdmissionsHeading, type: "heading", text: "Send us an enquiry", level: 2 },
      enquiry(B.rvAdmissionsForm, PUBLIC_ENQUIRY_FORM.riversideSchool),
      {
        id: B.rvAdmissionsContact,
        type: "contact",
        email: "admissions@example.org",
        phone: null,
        address: "Admissions office, 1 Example Road, Demo City",
      },
    ],
    seo: seo("Admissions", "How to ask about a place at the school."),
    ...publishedBy(GATE_STAFF.rvLead),
  },
  {
    id: WEB_PAGE.rvNews,
    ...rvEn,
    kind: "news",
    path: "/news/open-day",
    title: "Open day",
    blocks: [
      { id: B.rvNewsHeading, type: "heading", text: "Visit the campus", level: 3 },
      text(B.rvNewsText, "The library and laboratories will be open."),
    ],
    seo: seo("Open day", "Visit the campus on our open day."),
    ...unpublished("draft", 2),
  },
  {
    id: WEB_PAGE.rvArchived,
    ...rvEn,
    kind: "standard",
    path: "/old-notice",
    title: "Last term's notice",
    blocks: [text(B.rvArchivedText, "This notice has ended.")],
    seo: seo("Past notice", "A notice from last term.", true),
    ...unpublished("archived"),
  },
  {
    id: WEB_PAGE.lsHome,
    ...lsEn,
    kind: "standard",
    path: "/",
    title: "A bright place to begin",
    blocks: [
      { id: B.lsHomeHeading, type: "heading", text: "Play, explore, discover", level: 2 },
      image(B.lsHomeImage, "fil-m78-ls-garden", "A garden with raised flower beds and a sandpit"),
      { id: B.lsHomeLink, type: "link", label: "Ask about a place", href: "/admissions" },
    ],
    seo: seo("Early years centre", "An introduction to our early years centre."),
    ...publishedBy(GATE_STAFF.ls),
  },
  {
    id: WEB_PAGE.lsAdmissions,
    ...lsEn,
    kind: "admissions_landing",
    path: "/admissions",
    title: "Ask about a place",
    blocks: [
      text(B.lsAdmissionsText, "Send an enquiry and we will reply."),
      enquiry(B.lsAdmissionsForm, PUBLIC_ENQUIRY_FORM.littleSteps),
    ],
    seo: seo("Admissions", "Ask about a place at our centre."),
    ...publishedBy(GATE_STAFF.ls),
  },
  {
    id: WEB_PAGE.axHome,
    ...axTa,
    kind: "standard",
    path: "/",
    title: "எங்கள் பயிற்சி மையத்திற்கு வரவேற்கிறோம்",
    blocks: [
      { id: B.axHomeHeading, type: "heading", text: "தெளிவாகக் கற்போம்", level: 2 },
      text(B.axHomeText, "வகுப்புகள், பயிற்சித் தேர்வுகள், நூலகம்."),
      {
        id: B.axHomeLink,
        type: "link",
        label: "மேலும் அறிக",
        href: "https://www.example.org/apex",
      },
    ],
    seo: seo("பயிற்சி மையம்", "எங்கள் பயிற்சி மையத்தின் அறிமுகம்."),
    ...publishedBy(GATE_STAFF.ax),
  },
  {
    id: WEB_PAGE.axCourses,
    ...axTa,
    kind: "standard",
    path: "/courses",
    title: "பாடநெறிகள்",
    blocks: [
      { id: B.axCoursesHeading, type: "heading", text: "மாலை வகுப்புகள்", level: 3 },
      text(B.axCoursesText, "- கணிதம்\n- இயற்பியல்"),
    ],
    seo: seo("பாடநெறிகள்", "மையத்தில் வழங்கப்படும் பாடநெறிகள்."),
    ...unpublished("draft"),
  },
  {
    id: WEB_PAGE.nbHome,
    siteId: WEB_SITE.northbridge,
    locale: "en-US",
    kind: "standard",
    path: "/",
    title: "Study at Northbridge",
    blocks: [
      { id: B.nbHomeHeading, type: "heading", text: "A campus for ideas", level: 2 },
      text(B.nbHomeText, "Programs, research and campus life."),
    ],
    seo: seo("Northbridge", "An introduction to the university."),
    ...unpublished("draft"),
  },
];

const pending = {
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: suggestedAt,
} as const;
const seoOnly = { target: "seo" as const, proposedTitle: null, proposedBlocks: [] };

export const WEB_PAGE_DRAFTS: readonly PageDraftSuggestion[] = [
  {
    id: WEB_DRAFT.rvPage,
    tenantId: TENANT.riverside,
    ...rvEn,
    pageId: null,
    target: "page",
    proposedTitle: "Our library",
    proposedBlocks: [
      { id: B.draftPageHeading, type: "heading", text: "A quiet place to read", level: 2 },
      text(B.draftPageText, "The library is open on school days."),
    ],
    proposedSeo: seo("Our library", "About the school library."),
    reasons: ["The home page mentions the library, but no page describes it."],
    ...pending,
  },
  {
    id: WEB_DRAFT.rvNews,
    tenantId: TENANT.riverside,
    ...rvEn,
    pageId: WEB_PAGE.rvNews,
    target: "block_copy",
    proposedTitle: null,
    proposedBlocks: [text(B.draftNewsText, "Come and see the library and laboratories.")],
    proposedSeo: null,
    reasons: ["A direct invitation is easier to read."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.rvLead,
    decidedAt,
    createdAt: suggestedAt,
  },
  {
    id: WEB_DRAFT.lsSeo,
    tenantId: TENANT.littleSteps,
    ...lsEn,
    pageId: WEB_PAGE.lsHome,
    ...seoOnly,
    proposedSeo: seo("Early years centre and garden", "Play and discovery in a garden setting."),
    reasons: ["The page shows the garden, but its description does not mention it."],
    decision: "dismissed",
    decidedByStaffProfileId: GATE_STAFF.ls,
    decidedAt,
    createdAt: suggestedAt,
  },
  {
    id: WEB_DRAFT.axSeo,
    tenantId: TENANT.apex,
    ...axTa,
    pageId: WEB_PAGE.axCourses,
    ...seoOnly,
    proposedSeo: seo("மாலை நேரப் பாடநெறிகள்", "கணிதம் மற்றும் இயற்பியல் மாலை வகுப்புகள்."),
    reasons: ["The description can name the subjects listed on the page."],
    ...pending,
  },
];
