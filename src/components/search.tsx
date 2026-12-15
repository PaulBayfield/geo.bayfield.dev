// GeoPol's results in the search palette (Ctrl+K): the pages, the installed regions, and what's typed
// geocoded by the service itself (opens the playground). The shell adds the settings pages.

import { useCallback } from "react";
import { Globe, MapPin, api, useApi, type SearchLookup, type SearchResult, type SearchSource } from "@paulbayfield/ui";
import { query, type GeoResult, type Region } from "../lib/api";
import type { AppContextValue } from "../lib/app";
import { useSettings } from "../lib/settings";
import type { StringKey } from "../lib/i18n";
import { NAV } from "./Sidebar";
import { Flags } from "./Flags";

export function useSearch({ navigate }: AppContextValue): SearchSource {
  const { t, f } = useSettings();
  const regions = useApi<Region[]>("/app/regions").data;
  return useCallback(
    (q, keep) => {
      const out: SearchResult[] = [];
      for (const n of NAV) if (keep(t(n.label))) out.push({ key: `page:${n.page}`, section: t("pages"), title: t(n.label), icon: n.icon, run: () => navigate({ name: n.page }) });
      if (q)
        for (const r of regions ?? [])
          if (keep(r.name))
            out.push({
              key: `region:${r.id}`,
              section: t("regions"),
              title: r.name,
              extra: f.bytes(r.bytes),
              icon: r.countries.length ? <Flags codes={r.countries} max={1} size={12} /> : <Globe size={16} />,
              run: () => navigate({ name: "regions" }),
            });
      return out;
    },
    [regions, t, f, navigate],
  );
}

/** What's typed, geocoded (after a short pause), once three letters are typed. */
export function usePlaceLookup({ navigate }: AppContextValue): SearchLookup {
  const { t } = useSettings();
  return useCallback<SearchLookup>(
    async (raw) => {
      if (raw.trim().length < 3) return [];
      const r = await api<{ results: GeoResult[] }>(`/app/try/autocomplete${query({ q: raw, limit: 4 })}`);
      return r.results.map((p) => ({
        key: `place:${p.id}`,
        section: t("places"),
        title: p.label,
        extra: t(`layer_${p.layer}` as StringKey),
        icon: p.address.countryCode ? <Flags codes={[p.address.countryCode]} size={12} /> : <MapPin size={16} />,
        run: () => navigate({ name: "playground" }),
      }));
    },
    [t, navigate],
  );
}
