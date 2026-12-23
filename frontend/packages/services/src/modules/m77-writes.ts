import {
  MobileAppBuildSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
  type MobileAppBuildInput,
  type MobileAppKeyReplaceInput,
  type MobileAppProfileInput,
  type MobileAppReleaseInput,
  type MobileAppStatusInput,
  type MobileAppStoreListingInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M77 app, store text, build, release and signing key changes (NEX-769, D275): online only. */
interface Change<T> {
  readonly id: string;
  readonly input: T;
}
const profiles = (s: KeyScope) => queryKeys.m77.profiles(s, null).slice(0, -1);
const builds = (s: KeyScope) => queryKeys.m77.builds(s, null).slice(0, -1);
const listings = (s: KeyScope) => queryKeys.m77.listings(s, null).slice(0, -1);
const releases = (s: KeyScope) => queryKeys.m77.releases(s, null).slice(0, -1);
const keys = (s: KeyScope) => queryKeys.m77.signingKeys(s, null).slice(0, -1);
const at = (list: string, id: string, step = "") =>
  `/mobile-app-${list}/${encodeURIComponent(id)}${step}`;

export const useChangeMobileApp = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<MobileAppProfileInput>) => ({ path: at("profiles", id), body: input }),
    MobileAppProfileSchema,
    [profiles],
  );

/** Retiring also stops the builds under way. */
export const useSetMobileAppStatus = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<MobileAppStatusInput>) => ({
      path: at("profiles", id, "/status"),
      body: input,
    }),
    MobileAppProfileSchema,
    [profiles, builds],
  );

export const useChangeStoreListing = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: Change<MobileAppStoreListingInput>) => ({
      path: at("listings", id),
      body: input,
    }),
    MobileAppStoreListingSchema,
    [listings],
  );

export const useRequestAppBuild = () =>
  useOnlineWrite(
    "POST",
    (body: MobileAppBuildInput) => ({ path: "/mobile-app-builds", body }),
    MobileAppBuildSchema,
    [builds],
  );

export const useCancelAppBuild = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("builds", id, "/cancel") }),
    MobileAppBuildSchema,
    [builds],
  );

export const useSendAppRelease = () =>
  useOnlineWrite(
    "POST",
    (body: MobileAppReleaseInput) => ({ path: "/mobile-app-releases", body }),
    MobileAppReleaseSchema,
    [releases],
  );

export const useWithdrawAppRelease = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("releases", id, "/withdraw") }),
    MobileAppReleaseSchema,
    [releases],
  );

/** Answers with the reference of the new key, never with the key. */
export const useReplaceSigningKey = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<MobileAppKeyReplaceInput>) => ({
      path: at("signing-keys", id, "/replace"),
      body: input,
    }),
    MobileAppSigningKeyRefSchema,
    [keys],
  );
