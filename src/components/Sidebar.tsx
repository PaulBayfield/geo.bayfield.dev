// GeoPol's rows in the shared sidebar: the pages (with their number key), then the installed regions.

import type { ReactNode } from "react";
import { BookOpen, Crosshair, Gauge, Globe, Key, MapPin, Share, SidebarGroup, SidebarNav, SidebarRow, SidebarScroll, useApi } from "@paulbayfield/ui";
import type { Region } from "../lib/api";
import { useApp } from "../lib/app";
import type { Page } from "../lib/router";
import { useSettings } from "../lib/settings";
import type { StringKey } from "../lib/i18n";
import { Flags } from "./Flags";

export const NAV: { page: Page; label: StringKey; icon: ReactNode; key: string }[] = [
  { page: "overview", label: "overview", icon: <Gauge />, key: "1" },
  { page: "regions", label: "regions", icon: <Globe />, key: "2" },
  { page: "playground", label: "playground", icon: <Crosshair />, key: "3" },
  { page: "places", label: "customPlaces", icon: <MapPin />, key: "4" },
  { page: "keys", label: "apiKeys", icon: <Key />, key: "5" },
  { page: "docs", label: "docs", icon: <BookOpen />, key: "6" },
  { page: "nodes", label: "nodes", icon: <Share />, key: "7" },
];

export function GeoSidebar() {
  const { t, f } = useSettings();
  const { route, navigate, jobs } = useApp();
  // A region held by several servers (docs/distributed.md) is listed once, with the size of all its copies.
  const rows = useApi<Region[]>("/app/regions", true).data;
  const regions = rows && [...rows.reduce((m, r) => m.set(r.id, m.has(r.id) ? { ...m.get(r.id)!, bytes: m.get(r.id)!.bytes + r.bytes } : r), new Map<string, Region>()).values()];
  const busy = new Set((jobs ?? []).filter((j) => j.status === "running" || j.status === "queued").map((j) => j.region));
  const toRegions = () => navigate({ name: "regions" });

  return (
    <>
      <SidebarNav>
        {NAV.map((n) => (
          <SidebarRow key={n.page} icon={n.icon} label={t(n.label)} meta={n.key} active={route.name === n.page} onClick={() => navigate({ name: n.page })} />
        ))}
      </SidebarNav>
      <SidebarScroll>
        <SidebarGroup title={t("installedRegions")}>
          {regions?.length === 0 && <SidebarRow empty label={t("noRegionsShort")} onClick={toRegions} />}
          {(regions ?? []).map((r) => (
            <SidebarRow
              key={r.id}
              title={r.path}
              icon={
                <>
                  <span className={`region-dot${busy.has(r.id) ? " busy" : ""}`} />
                  <Flags codes={r.countries} max={2} size={12} />
                </>
              }
              label={r.name}
              meta={f.bytes(r.bytes)}
              onClick={toRegions}
            />
          ))}
          {[...busy]
            .filter((id) => !regions?.some((r) => r.id === id))
            .map((id) => (
              <SidebarRow key={id} empty icon={<span className="region-dot busy" />} label={jobs?.find((j) => j.region === id)?.name ?? id} meta={t("installing")} onClick={toRegions} />
            ))}
        </SidebarGroup>
      </SidebarScroll>
    </>
  );
}
