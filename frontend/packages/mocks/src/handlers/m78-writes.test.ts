import { Website } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { WEB_DRAFT, WEB_PAGE, WEB_SITE } from "../fixtures/ids-stage7-website";
import { server } from "../node";

const send = (method: string, path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const post = async (path: string, body?: unknown) => (await send("POST", path, body)).status;
const publish = (id: string) => post(`/website-pages/${id}/publish`);
const archive = (id: string) => post(`/website-pages/${id}/archive`);
const turn = (id: string, status: string) => post(`/websites/${id}/status`, { status });
const address = async (id: string, customDomain: string | null) =>
  (await send("PATCH", `/websites/${id}/domain`, { customDomain })).status;
const decide = (id: string, body: unknown) => post(`/website-page-drafts/${id}/decision`, body);
const page = (id: string) => mockDb.websitePages.find((row) => row.id === id)!;
const draft = (id: string) => mockDb.websitePageDrafts.find((row) => row.id === id)!;
const site = WEB_SITE.riversideSchool;
const valid = () =>
  Website.SitePagesSchema.safeParse({
    siteId: site,
    pages: mockDb.websitePages.filter((row) => row.siteId === site),
  }).success;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  expect(valid()).toBe(true);
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M78 publishing", () => {
  it("publishes a draft in a person's name, once", async () => {
    expect(await publish(WEB_PAGE.rvNews)).toBe(200);
    expect(page(WEB_PAGE.rvNews)).toMatchObject({ status: "published", version: 2 });
    expect(page(WEB_PAGE.rvNews).publishedByStaffProfileId).not.toBeNull();
    expect(await publish(WEB_PAGE.rvNews)).toBe(409);
    expect(await publish(WEB_PAGE.rvArchived)).toBe(409);
  });

  it("takes a page down, but not the start page of a site that is online", async () => {
    expect(await archive(WEB_PAGE.rvAdmissions)).toBe(200);
    expect(await archive(WEB_PAGE.rvAdmissions)).toBe(409);
    expect(await archive(WEB_PAGE.rvHomeEn)).toBe(200);
    expect(await archive(WEB_PAGE.rvHomeHi)).toBe(409);
    expect(await turn(site, "offline")).toBe(200);
    expect(await archive(WEB_PAGE.rvHomeHi)).toBe(200);
    expect(await turn(site, "published")).toBe(409);
  });
});

describe("M78 site", () => {
  it("goes offline and online again, only as a change", async () => {
    expect(await turn(site, "published")).toBe(409);
    expect(await turn(site, "offline")).toBe(200);
    expect(await turn(site, "published")).toBe(200);
    expect(await turn(site, "draft")).toBe(422);
  });

  it("takes one host name that no other site has", async () => {
    expect(await address(site, "school.example.org")).toBe(200);
    expect(await address(site, null)).toBe(200);
    mockDb.websites.find((row) => row.id === WEB_SITE.apex)!.customDomain = "apex.example.org";
    expect(await address(site, "apex.example.org")).toBe(409);
    const wrong = ["https://a.example.org", "a.example.org/x", "localhost", "10.0.0.1"];
    expect(await Promise.all(wrong.map((name) => address(site, name)))).toEqual([
      422, 422, 422, 422,
    ]);
  });
});

describe("M78 AI drafts", () => {
  const accept = { decision: "accepted" };

  it("become a new draft page at the path a person chose", async () => {
    expect(await decide(WEB_DRAFT.rvPage, accept)).toBe(400);
    expect(await decide(WEB_DRAFT.rvPage, { ...accept, path: "/admissions" })).toBe(409);
    expect(await decide(WEB_DRAFT.rvPage, { ...accept, path: "/Library" })).toBe(422);
    expect(await decide(WEB_DRAFT.rvPage, { ...accept, path: "/library" })).toBe(200);
    expect(page(draft(WEB_DRAFT.rvPage).pageId!)).toMatchObject({
      siteId: site,
      path: "/library",
      title: "Our library",
      status: "draft",
      publishedAt: null,
    });
    expect(await decide(WEB_DRAFT.rvPage, { decision: "dismissed" })).toBe(409);
  });

  it("change a draft beside the published page, which publishing then replaces", async () => {
    const home = structuredClone(page(WEB_PAGE.rvHomeEn));
    const [first] = home.blocks;
    Object.assign(draft(WEB_DRAFT.rvPage), {
      pageId: home.id,
      proposedBlocks: [
        { ...first, text: "Learn with us" },
        { id: "block-new", type: "text", markdown: "New" },
      ],
    });
    expect(await decide(WEB_DRAFT.rvPage, accept)).toBe(200);
    expect(page(home.id)).toEqual(home);
    const next = draft(WEB_DRAFT.rvPage).pageId!;
    expect(page(next)).toMatchObject({ status: "draft", version: home.version + 1 });
    expect(page(next).blocks).toHaveLength(home.blocks.length + 1);
    expect(page(next).blocks[0]).toMatchObject({ text: "Learn with us" });
    expect(await publish(next)).toBe(200);
    expect(page(home.id).status).toBe("archived");
    expect(page(next).status).toBe("published");
  });

  it("cannot bring a form onto a page that has none", async () => {
    const form = { id: "block-form", type: "enquiry_form" as const, enquiryFormId: "form-1" };
    draft(WEB_DRAFT.rvPage).proposedBlocks = [form];
    expect(await decide(WEB_DRAFT.rvPage, { ...accept, path: "/library" })).toBe(409);
    expect(draft(WEB_DRAFT.rvPage).decision).toBe("pending");
    expect(await decide(WEB_DRAFT.rvPage, { decision: "dismissed" })).toBe(200);
  });
});

describe("M78 access", () => {
  const all = (siteId: string, pageId: string, draftId: string) =>
    Promise.all([
      turn(siteId, "offline"),
      publish(pageId),
      archive(pageId),
      address(siteId, null),
      decide(draftId, { decision: "dismissed" }),
    ]);

  it("hides another institution's website", async () => {
    expect(await all(WEB_SITE.apex, WEB_PAGE.axCourses, WEB_DRAFT.axSeo)).toEqual([
      404, 404, 404, 404, 404,
    ]);
  });

  it.each([
    ["m78.pages.publish", [403, 403, 403, 200, 200]],
    ["m78.website.manage", [200, 200, 200, 403, 403]],
  ])("keeps publishing and managing apart: without %s", async (code, expected) => {
    for (const role of mockDb.roles) {
      role.permissions = role.permissions.filter((held) => held !== code);
    }
    const answers = await all(site, WEB_PAGE.rvNews, WEB_DRAFT.rvPage);
    expect(answers).toEqual(expected);
  });
});
