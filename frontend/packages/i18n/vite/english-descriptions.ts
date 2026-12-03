import en from "../messages/en.json";

export default Object.fromEntries(
  Object.entries(en).map(([key, entry]) => [key, entry.description]),
) as Record<keyof typeof en, string>;
