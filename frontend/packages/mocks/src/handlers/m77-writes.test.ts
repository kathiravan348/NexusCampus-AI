import { MobileAppSigningKeyRefSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import {
  APP_BUILD,
  APP_KEY,
  APP_LISTING,
  APP_PROFILE,
  APP_RELEASE,
} from "../fixtures/ids-stage7-apps";
import { server } from "../node";

const send = (method: string, path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1/mobile-app-${path}`, {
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
const patch = async (path: string, body: unknown) => (await send("PATCH", path, body)).status;
const rv = APP_PROFILE.riverside;
const names = { appName: "Riverside", shortName: "Rvs", defaultLocale: "en-IN" };
const texts = {
  title: "Riverside",
  shortDescription: "One place.",
  description: "All in one place.",
  privacyPolicyUrl: "https://www.example.org/privacy",
  supportUrl: "https://www.example.org/support",
};
const turn = (id: string, status: string) => post(`profiles/${id}/status`, { status });
const build = (version: string, platform = "android", profileId: string = rv) =>
  post("builds", { profileId, platform, version });
const stop = (id: string) => post(`builds/${id}/cancel`);
const release = (buildId: string, track: string) => post("releases", { buildId, track });
const withdraw = (id: string) => post(`releases/${id}/withdraw`);
const replace = (id: string, leaked = false) => post(`signing-keys/${id}/replace`, { leaked });
const buildRow = (id: string) => mockDb.mobileAppBuilds.find((row) => row.id === id)!;
const releaseRow = (id: string) => mockDb.mobileAppReleases.find((row) => row.id === id)!;
const keyRow = (id: string) => mockDb.mobileAppSigningKeys.find((row) => row.id === id)!;
const drop = (code: string) => {
  for (const role of mockDb.roles) {
    role.permissions = role.permissions.filter((held) => held !== code);
  }
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M77 the app and its store pages", () => {
  it("changes names and main language only", async () => {
    expect(await patch(`profiles/${rv}`, names)).toBe(200);
    expect(await patch(`profiles/${rv}`, { ...names, defaultLocale: "ta-IN" })).toBe(400);
    expect(await patch(`profiles/${rv}`, { ...names, bundleId: "org.other.app" })).toBe(422);
    expect(await patch(`listings/${APP_LISTING.rvIosEn}`, texts)).toBe(200);
    const unsafe = { ...texts, supportUrl: "http://www.example.org" };
    expect(await patch(`listings/${APP_LISTING.rvIosEn}`, unsafe)).toBe(422);
  });

  it("is retired for good, which stops the builds under way", async () => {
    expect(await turn(rv, "active")).toBe(409);
    expect(await turn(rv, "retired")).toBe(200);
    expect(buildRow(APP_BUILD.rvIos2).status).toBe("cancelled");
    expect(buildRow(APP_BUILD.rvAndroid2).status).toBe("cancelled");
    expect(buildRow(APP_BUILD.lsAndroid1).status).toBe("succeeded");
    expect(await turn(rv, "active")).toBe(409);
    expect(await patch(`profiles/${rv}`, names)).toBe(409);
    expect(await patch(`listings/${APP_LISTING.rvIosEn}`, texts)).toBe(409);
    expect(await build("2.0.0")).toBe(409);
    expect(await release(APP_BUILD.rvIos1, "production")).toBe(409);
  });
});

describe("M77 builds", () => {
  it("run one at a time per platform, each with a higher version", async () => {
    expect(await build("2.0.0")).toBe(409);
    expect(await stop(APP_BUILD.rvAndroid2)).toBe(200);
    expect(await stop(APP_BUILD.rvAndroid2)).toBe(409);
    expect(await build("1.1.0")).toBe(409);
    expect(await build("1.0.9")).toBe(409);
    expect(await build("1.10")).toBe(422);
    expect(await build("1.10.0")).toBe(201);
    expect(mockDb.mobileAppBuilds.at(-1)).toMatchObject({
      status: "queued",
      buildNumber: 3,
      signingKeyId: APP_KEY.rvAndroid,
    });
  });

  it("need an app in use and a key in use", async () => {
    expect(await stop(APP_BUILD.rvAndroid2)).toBe(200);
    Object.assign(keyRow(APP_KEY.rvAndroid), {
      status: "revoked",
      rotatedAt: "2026-12-22T09:00:00Z",
    });
    expect(await build("2.0.0")).toBe(409);
  });
});

describe("M77 releases", () => {
  it("go out in the sender's name, to everyone only after testers", async () => {
    expect(await release(APP_BUILD.rvIos1, "production")).toBe(201);
    expect(releaseRow(APP_RELEASE.rvIosProduction)).toMatchObject({ status: "submitted" });
    expect(releaseRow(APP_RELEASE.rvIosProduction).submittedByStaffProfileId).not.toBeNull();
    expect(await release(APP_BUILD.rvIos1, "production")).toBe(409);
    expect(await release(APP_BUILD.rvAndroid1, "production")).toBe(409);
    expect(await release(APP_BUILD.rvAndroid1, "beta")).toBe(201);
    expect(await release(APP_BUILD.rvIos2, "internal")).toBe(409);
  });

  it("can be taken back until they are available", async () => {
    expect(await withdraw(APP_RELEASE.rvIosBeta)).toBe(200);
    expect(await withdraw(APP_RELEASE.rvIosBeta)).toBe(409);
    expect(await withdraw(APP_RELEASE.rvIosInternal)).toBe(409);
  });

  it("need a store page before everyone gets the app", async () => {
    mockDb.mobileAppListings = [];
    expect(await release(APP_BUILD.rvIos1, "production")).toBe(409);
  });
});

describe("M77 signing keys", () => {
  it("are replaced by a reference only, and not while a build uses them", async () => {
    expect(await replace(APP_KEY.rvAndroid)).toBe(409);
    expect(await stop(APP_BUILD.rvAndroid2)).toBe(200);
    const answer = await send("POST", `signing-keys/${APP_KEY.rvAndroid}/replace`, {
      leaked: false,
    });
    expect(answer.status).toBe(201);
    const body = (await answer.json()) as object;
    expect(MobileAppSigningKeyRefSchema.parse(body).status).toBe("active");
    expect(Object.keys(body).filter((key) => /secret|password|private|vault/i.test(key))).toEqual(
      [],
    );
    expect(keyRow(APP_KEY.rvAndroid).status).toBe("rotated");
    expect(await release(APP_BUILD.rvAndroid1, "beta")).toBe(201);
    expect(await replace(APP_KEY.rvAndroid)).toBe(409);
  });

  it("that leaked are withdrawn, with every build they signed", async () => {
    expect(await stop(APP_BUILD.rvIos2)).toBe(200);
    expect(await replace(APP_KEY.rvIos, true)).toBe(201);
    expect(keyRow(APP_KEY.rvIos).status).toBe("revoked");
    expect(await release(APP_BUILD.rvIos1, "production")).toBe(409);
  });
});

describe("M77 access", () => {
  const manage = (id: string, listing: string, buildId: string) =>
    Promise.all([
      patch(`profiles/${id}`, names),
      patch(`listings/${listing}`, texts),
      build("9.0.0", "android", id),
      stop(buildId),
      turn(id, "retired"),
    ]);
  const submit = (buildId: string, releaseId: string, keyId: string) =>
    Promise.all([release(buildId, "beta"), withdraw(releaseId), replace(keyId)]);

  it("hides another institution's app", async () => {
    const { littleSteps } = APP_PROFILE;
    const own = await manage(littleSteps, APP_LISTING.lsAndroidEn, APP_BUILD.lsAndroid1);
    const sent = await submit(
      APP_BUILD.lsAndroid1,
      APP_RELEASE.lsAndroidProduction,
      APP_KEY.lsAndroid,
    );
    expect([...own, ...sent]).toEqual(Array(8).fill(404));
  });

  it("keeps managing and sending apart", async () => {
    drop("m77.apps.manage");
    const own = await manage(rv, APP_LISTING.rvIosEn, APP_BUILD.rvIos2);
    expect(own).toEqual(Array(5).fill(403));
    resetMockDb();
    drop("m77.releases.submit");
    const sent = await submit(APP_BUILD.rvAndroid1, APP_RELEASE.rvIosBeta, APP_KEY.rvIos);
    expect(sent).toEqual(Array(3).fill(403));
  });
});
