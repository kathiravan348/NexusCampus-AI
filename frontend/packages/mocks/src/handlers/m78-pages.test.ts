import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PUBLIC_ENQUIRY_FORM, TENANT, USER } from "../fixtures";
import { WEB_PAGE, WEB_SITE } from "../fixtures/ids-stage7-website";
import { server } from "../node";

const send = async (method: string, path: string, body: unknown = {}) =>
  (
    await fetch(`http://localhost/api/v1/website-pages${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        [MOCK_HEADER.tenant]: TENANT.riverside,
        [MOCK_HEADER.user]: USER.rvHelen,
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
    })
  ).status;
const page = (id: string) => mockDb.websitePages.find((row) => row.id === id)!;
const made = () => mockDb.websitePages.at(-1)!;
const change = (id: string, values: object = {}) => {
  const { updatedAt, title, blocks, seo } = page(id);
  return send("PATCH", `/${id}`, { updatedAt, title, blocks, seo, ...values });
};
const create = (values: object = {}) =>
  send("POST", "", {
    siteId: WEB_SITE.riversideSchool,
    locale: "en-IN",
    kind: "standard",
    path: "/library",
    title: "Library",
    blocks: [{ id: "block-a", type: "text", markdown: "Open daily" }],
    seo: { title: "Library", description: "Our library.", canonicalUrl: null, noIndex: false },
    ...values,
  });
const link = (href: string) => ({ id: "block-l", type: "link", label: "Go", href });
const image = { id: "block-i", type: "image", fileId: "fil-other", alt: "A picture" };
const form = { id: "block-f", type: "enquiry_form", enquiryFormId: PUBLIC_ENQUIRY_FORM.apex };

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M78 new pages", () => {
  it("start as a draft, one per language and path", async () => {
    expect(await create()).toBe(201);
    expect(made()).toMatchObject({ status: "draft", version: 1, publishedAt: null });
    expect(await create()).toBe(409);
    expect(await create({ locale: "hi-IN" })).toBe(201);
    expect(await create({ locale: "ta-IN" })).toBe(400);
    expect(await create({ path: "/admissions" })).toBe(409);
    expect(await create({ path: "/old-notice" })).toBe(201);
    expect(made().version).toBe(2);
    expect(await create({ path: "/x", status: "published" })).toBe(422);
  });

  it("get the institution's own enquiry form from the server, and only on an admissions page", async () => {
    expect(await create({ blocks: [form] })).toBe(400);
    expect(await create({ kind: "admissions_landing", blocks: [form] })).toBe(400);
    expect(await create({ kind: "admissions_landing" })).toBe(201);
    expect(made().blocks.at(-1)).toMatchObject({
      type: "enquiry_form",
      enquiryFormId: PUBLIC_ENQUIRY_FORM.riversideSchool,
    });
  });

  it("take no foreign picture and no link that is not https or a path", async () => {
    expect(await create({ blocks: [image] })).toBe(400);
    const wrong = [
      "javascript:alert(1)",
      "http://example.org",
      "//example.org",
      "data:text/html,x",
    ];
    expect(await Promise.all(wrong.map((href) => create({ blocks: [link(href)] })))).toEqual([
      422, 422, 422, 422,
    ]);
    expect(await create({ blocks: [link("https://example.org/a"), link("/a")] })).toBe(422);
    expect(await create({ blocks: [link("/admissions")] })).toBe(201);
  });
});

describe("M78 changing pages", () => {
  it("leaves the published page alone and makes one draft beside it", async () => {
    const before = structuredClone(page(WEB_PAGE.rvHomeEn));
    expect(await change(WEB_PAGE.rvHomeEn, { title: "Hello" })).toBe(200);
    expect(page(WEB_PAGE.rvHomeEn)).toEqual(before);
    expect(made()).toMatchObject({ status: "draft", title: "Hello", version: 2, path: "/" });
    expect(await change(WEB_PAGE.rvHomeEn, { title: "Again" })).toBe(409);
    expect(await change(made().id, { title: "Again" })).toBe(200);
    expect(made()).toMatchObject({ title: "Again", version: 2 });
  });

  it("refuses a save from an older state", async () => {
    const { updatedAt } = page(WEB_PAGE.rvNews);
    expect(await change(WEB_PAGE.rvNews, { title: "First" })).toBe(200);
    expect(await change(WEB_PAGE.rvNews, { title: "Second", updatedAt })).toBe(409);
    expect(page(WEB_PAGE.rvNews).title).toBe("First");
  });

  it("keeps the form and lets pictures only stay or go", async () => {
    const { blocks } = page(WEB_PAGE.rvAdmissions);
    const without = blocks.filter(({ type }) => type !== "enquiry_form");
    expect(await change(WEB_PAGE.rvAdmissions, { blocks: without })).toBe(400);
    expect(await change(WEB_PAGE.rvAdmissions, { blocks: [...without, form] })).toBe(400);
    expect(await change(WEB_PAGE.rvAdmissions, { blocks: [...blocks].reverse() })).toBe(200);
    const home = page(WEB_PAGE.rvHomeEn).blocks;
    expect(await change(WEB_PAGE.rvHomeEn, { blocks: [...home, image] })).toBe(400);
    const less = home.filter(({ type }) => type !== "image");
    expect(await change(WEB_PAGE.rvHomeEn, { blocks: less })).toBe(200);
  });

  it("throws only a draft away", async () => {
    expect(await send("DELETE", `/${WEB_PAGE.rvHomeEn}`)).toBe(409);
    expect(await send("DELETE", `/${WEB_PAGE.rvNews}`)).toBe(200);
    expect(page(WEB_PAGE.rvNews)).toBeUndefined();
  });
});

describe("M78 page access", () => {
  it("hides another institution's pages, and needs the manage right", async () => {
    expect(await create({ siteId: WEB_SITE.apex, locale: "ta-IN" })).toBe(404);
    expect(await change(WEB_PAGE.axCourses)).toBe(404);
    expect(await send("DELETE", `/${WEB_PAGE.axCourses}`)).toBe(404);
    for (const role of mockDb.roles) {
      role.permissions = role.permissions.filter((code) => code !== "m78.website.manage");
    }
    expect(await create()).toBe(403);
    expect(await change(WEB_PAGE.rvNews)).toBe(403);
    expect(await send("DELETE", `/${WEB_PAGE.rvNews}`)).toBe(403);
  });
});
