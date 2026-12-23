import {
  ExtensionInstallSchema,
  type ExtensionApprovalInput,
  type ExtensionRejectionInput,
  type ExtensionRequestInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M76 asking for, approving, installing and removing an extension (NEX-767, D272): online only. */
const PATH = "/extension-installs";
const step = (id: string, name: string) => `${PATH}/${encodeURIComponent(id)}/${name}`;
/** What an institution sees of the catalogue depends on its own installs (D242). */
const CHANGED = [
  (s: KeyScope) => queryKeys.m76.installs(s, null).slice(0, -1),
  (s: KeyScope) => queryKeys.m76.extensions(s, null).slice(0, -1),
  (s: KeyScope) => queryKeys.m76.versions(s, null).slice(0, -1),
];

export const useRequestExtension = () =>
  useOnlineWrite(
    "POST",
    (body: ExtensionRequestInput) => ({ path: PATH, body }),
    ExtensionInstallSchema,
    CHANGED,
  );

export const useApproveExtension = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ExtensionApprovalInput }) => ({
      path: step(id, "approve"),
      body: input,
    }),
    ExtensionInstallSchema,
    CHANGED,
  );

export const useRejectExtension = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ExtensionRejectionInput }) => ({
      path: step(id, "reject"),
      body: input,
    }),
    ExtensionInstallSchema,
    CHANGED,
  );

export const useInstallExtension = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: step(id, "install") }),
    ExtensionInstallSchema,
    CHANGED,
  );

export const useRemoveExtension = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: step(id, "remove") }),
    ExtensionInstallSchema,
    CHANGED,
  );
