import { Website } from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M78 writing pages (NEX-782, D274): online only; every save is a draft. */
const pages = (s: KeyScope) => queryKeys.m78.pages(s, null).slice(0, -1);
const PATH = "/website-pages";

export const useCreateWebPage = () =>
  useOnlineWrite(
    "POST",
    (body: Website.PageCreateInput) => ({ path: PATH, body }),
    Website.PageSchema,
    [pages],
  );

/** Changes a draft, or makes one beside a published or archived page. */
export const useChangeWebPage = () =>
  useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: Website.PageChangeInput }) => ({
      path: `${PATH}/${encodeURIComponent(id)}`,
      body: input,
    }),
    Website.PageSchema,
    [pages],
  );

export const useDiscardWebPage = () =>
  useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `${PATH}/${encodeURIComponent(id)}` }),
    Website.PageSchema,
    [pages],
  );
