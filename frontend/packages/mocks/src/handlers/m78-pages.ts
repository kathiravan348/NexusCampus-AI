import { Website } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { PUBLIC_ENQUIRY_FORMS } from "../fixtures/public-enquiry";
import { draftFor, ownPage, pageAt, savePage, validPage } from "./m78-writes";
import { onlineWrite, ownRow } from "./online-write";
import { newId } from "./write";

/** M78 writing pages (NEX-782, D274). Every save is a draft; publishing is a step of its own. */
const MANAGE = { module: "M78", permission: "m78.website.manage" } as const;
type Blocks = Website.Page["blocks"];

const refuse = (path: string): never => {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid value" }]);
};

const formsOf = (blocks: Blocks) =>
  JSON.stringify(blocks.filter(({ type }) => type === "enquiry_form"));

/** The form stays as it is, and a picture is one the page already has: no foreign form or file gets in. */
function checkBlocks(blocks: Blocks, before: Blocks) {
  const files = new Set(before.flatMap((block) => (block.type === "image" ? [block.fileId] : [])));
  const foreign = blocks.some((block) => block.type === "image" && !files.has(block.fileId));
  if (foreign || formsOf(blocks) !== formsOf(before)) refuse("blocks");
}

export const m78PageHandlers = [
  onlineWrite("post", "/website-pages", MANAGE, ({ viewer, now, input }) => {
    const values = input(Website.PageCreateInputSchema);
    const site = ownRow(mockDb.websites, viewer, values.siteId);
    if (!site.locales.includes(values.locale)) refuse("locale");
    checkBlocks(values.blocks, []);
    if (pageAt(values, "draft") || pageAt(values, "published")) throw new ApiFailure("conflict");
    const form = PUBLIC_ENQUIRY_FORMS.find((row) => row.institutionId === site.institutionId);
    if (values.kind === "admissions_landing" && !form) throw new ApiFailure("conflict");
    const blocks: Blocks =
      values.kind === "admissions_landing" && form
        ? [...values.blocks, { id: newId("block"), type: "enquiry_form", enquiryFormId: form.id }]
        : values.blocks;
    const older = mockDb.websitePages.filter(
      (row) => row.siteId === site.id && row.locale === values.locale && row.path === values.path,
    );
    const row = validPage({
      ...values,
      blocks,
      id: newId("web-page"),
      status: "draft",
      version: Math.max(0, ...older.map(({ version }) => version)) + 1,
      publishedAt: null,
      publishedByStaffProfileId: null,
      updatedAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "websitePage",
      fields: ["locale", "kind", "path", "title", "blocks", "seo", "status"],
      apply: () => savePage(row),
    };
  }),
  onlineWrite("patch", "/website-pages/:id", MANAGE, ({ viewer, id, now, input }) => {
    const { updatedAt, ...values } = input(Website.PageChangeInputSchema);
    const old = ownPage(viewer, id);
    const draft = pageAt(old, "draft");
    if (old.updatedAt !== updatedAt || (draft && draft.id !== id)) {
      throw new ApiFailure("conflict");
    }
    checkBlocks(values.blocks, old.blocks);
    const row = validPage({ ...draftFor(old, now), ...values });
    return {
      row,
      targetType: "websitePage",
      fields: ["title", "blocks", "seo", ...(row.id === id ? [] : ["status", "version"])],
      apply: () => savePage(row),
    };
  }),
  onlineWrite("delete", "/website-pages/:id", MANAGE, ({ viewer, id }) => {
    const row = ownPage(viewer, id);
    if (row.status !== "draft") throw new ApiFailure("conflict");
    return {
      row,
      targetType: "websitePage",
      fields: ["deleted"],
      apply: () => {
        mockDb.websitePages = mockDb.websitePages.filter((page) => page.id !== id);
      },
    };
  }),
];
