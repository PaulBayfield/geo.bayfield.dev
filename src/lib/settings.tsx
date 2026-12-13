// Device preferences, kept in localStorage: the shared ones (theme, language, layout) from
// @paulbayfield/ui, plus GeoPol's own (the playground's mode and language).

import { createSettings, type BaseSettings } from "@paulbayfield/ui";
import { strings, type StringKey } from "./i18n";
import { geoFormats } from "./formats";

export type { Theme } from "@paulbayfield/ui";

export interface Settings extends BaseSettings {
  /** The playground's mode and language. */
  playgroundMode: "autocomplete" | "search" | "reverse";
  playgroundLang: string;
}

const store = createSettings<Settings, StringKey, ReturnType<typeof geoFormats>>({
  app: "geopol",
  defaults: { playgroundMode: "autocomplete", playgroundLang: "" },
  strings,
  formats: geoFormats,
});

export const SettingsProvider = store.SettingsProvider;
export const useSettings = store.useSettings;
