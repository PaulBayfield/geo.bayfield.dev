// Regions: the map (installed in colour, click a country to pick it), the catalog of dumps grouped by
// continent, and the installed regions with their size, date and automatic updates. With nodes
// (docs/distributed.md), a region can be installed on any active node, and the list says which server
// holds what: a region held by two servers has two rows.

import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource } from "maplibre-gl";
import { api, type CatalogRegion, type NodesList, type Region, type ServiceSettings } from "../lib/api";
import { useApp } from "../lib/app";
import { boundsOf, loadCountryShapes, regionCovers, type CountryShapes } from "../lib/countries";
import { isoByName } from "../lib/flags";
import { invalidate, useApi } from "../lib/hooks";
import { useSettings } from "../lib/settings";
import { ConfirmDialog, Flags, Spinner, useToast } from "./common";
import { MapCanvas, type MapInstance } from "./MapCanvas";
import { Download, RefreshCw, Search, Trash, X } from "./icons";
import { Switch } from "./settings/common";

type Status = "installed" | "busy" | "available";

/** A server a region can be installed on. */
interface Server {
  id: string;
  name: string;
  /** Connected (this server always is). */
  ready: boolean;
  databaseBytes?: number;
}

type InstallOptions = { languages?: string[]; houseNumbers?: boolean; server?: string };

const LOCAL = "local";
const holderKey = (region: string, server: string | null) => `${region}@${server ?? LOCAL}`;

export function RegionsPage() {
  const { t, f } = useSettings();
  const { admin, jobs, reloadJobs } = useApp();
  const toast = useToast();
  const regionsReq = useApi<Region[]>("/app/regions", true);
  const catalogReq = useApi<CatalogRegion[]>("/app/catalog");
  const serviceSettings = useApi<ServiceSettings>("/app/settings").data;
  const nodesReq = useApi<NodesList>("/app/nodes");
  const [selected, setSelected] = useState<CatalogRegion | null>(null);
  const [filter, setFilter] = useState("");
  const [removing, setRemoving] = useState<Region | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const map = useRef<MapInstance | null>(null);
  const [base, setBase] = useState<CountryShapes | null>(null);
  useEffect(() => {
    void loadCountryShapes().then(setBase);
  }, []);

  /** Each region's holders (rows), by region id. */
  const installed = useMemo(() => {
    const m = new Map<string, Region[]>();
    for (const r of regionsReq.data ?? []) m.set(r.id, [...(m.get(r.id) ?? []), r]);
    return m;
  }, [regionsReq.data]);
  const waiting = (jobs ?? []).filter((j) => j.status === "running" || j.status === "queued");
  const busy = useMemo(() => new Set(waiting.map((j) => j.region)), [jobs]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Region and server pairs with an import queued or running. */
  const busyOn = useMemo(() => new Set(waiting.map((j) => holderKey(j.region, j.nodeId))), [jobs]); // eslint-disable-line react-hooks/exhaustive-deps
  const servers = useMemo<Server[]>(
    () => [
      { id: LOCAL, name: t("thisServer"), ready: true },
      ...(nodesReq.data?.nodes ?? [])
        .filter((n) => n.status === "active")
        .map((n) => ({ id: n.id, name: n.name, ready: n.connected, databaseBytes: n.capacity.databaseBytes })),
    ],
    [nodesReq.data, t],
  );
  const serverName = (id: string) => servers.find((s) => s.id === id)?.name ?? id;
  const ready = (id: string) => servers.find((s) => s.id === id)?.ready ?? false;
  /** More than one server: say which holds what. */
  const several = servers.length > 1 || (regionsReq.data ?? []).some((r) => r.server !== LOCAL);
  const status = (id: string): Status => (busy.has(id) ? "busy" : installed.has(id) ? "installed" : "available");

  // When a job finishes, the installed list changes.
  const doneCount = (jobs ?? []).filter((j) => j.status === "done").length;
  useEffect(() => {
    invalidate("/app/regions");
    regionsReq.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneCount]);

  // Country → the catalog region covering it, and each country's status, for the map.
  const byCountry = useMemo(() => {
    const m = new Map<string, CatalogRegion>();
    if (base) for (const r of catalogReq.data ?? []) for (const name of regionCovers(r, base)) if (!m.has(name)) m.set(name, r);
    return m;
  }, [catalogReq.data, base]);

  /** Each catalog region's countries, as ISO codes (for flags). */
  const flagsOf = useMemo(() => {
    const iso = base ? isoByName(base) : new Map<string, string>();
    const m = new Map<string, string[]>();
    if (base) for (const r of catalogReq.data ?? []) m.set(r.id, regionCovers(r, base).map((n) => iso.get(n)).filter((c): c is string => !!c));
    return m;
  }, [catalogReq.data, base]);

  /** What the selection covers on the map: one region's countries, or every country of a continent. */
  const isSelected = (r: CatalogRegion | undefined) => !!r && !!selected && (r.id === selected.id || (selected.isContinent && r.continent === selected.continent));

  const shapes = useMemo(() => {
    const fc = base ?? { type: "FeatureCollection" as const, features: [] };
    return {
      ...fc,
      features: fc.features.map((feat, i) => {
        const r = byCountry.get(feat.properties.name);
        return { ...feat, id: i, properties: { ...feat.properties, region: r?.id ?? "", status: r ? status(r.id) : "none", selected: isSelected(r) } };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byCountry, installed, busy, selected, base]);

  // Show what's selected: zoom to its countries (a continent's, or the region's own).
  useEffect(() => {
    const m = map.current;
    if (!m || !selected || !base) return;
    const picked = base.features.filter((f) => isSelected(byCountry.get(f.properties.name)));
    let b = boundsOf(picked);
    // A giant (Russia in Europe) would zoom out to half the world: frame the others when that's much tighter.
    const width = (x: [number, number, number, number] | null) => (x ? x[2] - x[0] : 0);
    const trimmed = boundsOf(picked.filter((f) => width(boundsOf([f])) <= 90));
    if (trimmed && width(trimmed) < width(b) / 2) b = trimmed;
    if (b) m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 40, bottom: 40, left: 40, right: 360 }, maxZoom: 6, duration: 700 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, base, byCountry]);

  const drawLayers = (m: MapInstance, dark: boolean) => {
    if (m.getSource("countries")) return;
    m.addSource("countries", { type: "geojson", data: shapes });
    const available = dark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)";
    m.addLayer({
      id: "countries-fill",
      type: "fill",
      source: "countries",
      paint: {
        "fill-color": ["match", ["get", "status"], "installed", "#2bb39a", "busy", "#e8a33d", "available", available, "rgba(0,0,0,0)"],
        "fill-opacity": ["case", ["get", "selected"], 0.75, ["match", ["get", "status"], "installed", 0.45, "busy", 0.5, 1]],
      },
    });
    m.addLayer({
      id: "countries-line",
      type: "line",
      source: "countries",
      paint: {
        "line-color": ["case", ["get", "selected"], "#2383e2", dark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.15)"],
        "line-width": ["case", ["get", "selected"], 2, 0.5],
      },
    });
    m.on("mousemove", "countries-fill", (e) => {
      m.getCanvas().style.cursor = e.features?.[0]?.properties?.region ? "pointer" : "";
    });
    m.on("mouseleave", "countries-fill", () => (m.getCanvas().style.cursor = ""));
  };

  useEffect(() => {
    (map.current?.getSource("countries") as GeoJSONSource | undefined)?.setData(shapes);
  }, [shapes]);

  const install = async (r: CatalogRegion, options?: InstallOptions) => {
    try {
      await api(`/app/regions/${encodeURIComponent(r.id)}/install`, { body: options ?? {} });
      toast(t("importQueued", { name: options?.server && options.server !== LOCAL ? `${r.name} (${serverName(options.server)})` : r.name }));
      reloadJobs();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const continents = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const groups = new Map<string, CatalogRegion[]>();
    for (const r of catalogReq.data ?? []) {
      if (q && !r.name.toLowerCase().includes(q) && !r.path.includes(q)) continue;
      groups.set(r.continent, [...(groups.get(r.continent) ?? []), r]);
    }
    return [...groups];
  }, [catalogReq.data, filter]);

  return (
    <div className="regions-page">
      <div className="regions-map-wrap">
        <MapCanvas
          className="regions-map"
          center={[12, 47]}
          zoom={2.6}
          onReady={(m) => (map.current = m)}
          onStyle={drawLayers}
          onClick={(e, m) => {
            const hit = m.queryRenderedFeatures(e.point, { layers: ["countries-fill"] })[0];
            const id = hit?.properties?.region as string | undefined;
            setSelected(id ? (catalogReq.data?.find((r) => r.id === id) ?? null) : null);
          }}
        />
        <div className="map-legend">
          <span>
            <i className="swatch installed" />
            {t("installed")}
          </span>
          <span>
            <i className="swatch busy" />
            {t("importing")}
          </span>
          <span className="muted">{t("clickCountry")}</span>
        </div>
        {selected && (
          <RegionCard
            key={selected.id}
            region={selected}
            installed={installed.get(selected.id)}
            flags={flagsOf.get(selected.id) ?? []}
            flagsOf={flagsOf}
            servers={several ? servers : []}
            busyOn={(server) => busyOn.has(holderKey(selected.id, server))}
            defaults={serviceSettings?.data}
            countries={selected.isContinent ? (catalogReq.data ?? []).filter((r) => r.continent === selected.continent && !r.isContinent) : []}
            statusOf={status}
            onPick={setSelected}
            onInstall={(o) => void install(selected, o)}
            onClose={() => setSelected(null)}
          />
        )}
      </div>

      <div className="page regions-lists">
        <section>
          <h2 className="section-title">{t("installedRegions")}</h2>
          {regionsReq.data?.length === 0 && <p className="muted">{t("noRegions")}</p>}
          <div className="table-wrap">
            {(regionsReq.data?.length ?? 0) > 0 && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("region")}</th>
                    {several && <th>{t("server")}</th>}
                    <th className="num">{t("features")}</th>
                    <th className="num">{t("addresses")}</th>
                    <th className="num">{t("size")}</th>
                    <th>{t("dataFrom")}</th>
                    <th>{t("autoUpdate")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {regionsReq.data!.map((r) => {
                    const entry = catalogReq.data?.find((c) => c.id === r.id);
                    const rowBusy = busyOn.has(holderKey(r.id, r.server === LOCAL ? null : r.server));
                    const reachable = r.server === LOCAL || (r.serverStatus === "active" && ready(r.server));
                    const query = r.server === LOCAL ? "" : `?server=${encodeURIComponent(r.server)}`;
                    return (
                      <tr key={holderKey(r.id, r.server)}>
                        <td>
                          <button className="link-button strong with-flag" onClick={() => entry && setSelected(entry)}>
                            <Flags codes={r.countries.length ? r.countries : (flagsOf.get(r.id) ?? [])} />
                            {r.name}
                          </button>
                          <div className="small muted">
                            {r.languages.join(", ")}
                            {!r.houseNumbers && ` · ${t("noHouseNumbers")}`}
                          </div>
                        </td>
                        {several && (
                          <td className="small">
                            {r.server === LOCAL ? t("thisServer") : (r.serverName ?? r.server)}
                            {r.serverStatus === "suspended" ? (
                              <span className="badge warn">{t("serverSuspended")}</span>
                            ) : (
                              !reachable && <span className="badge warn">{t("serverOffline")}</span>
                            )}
                          </td>
                        )}
                        <td className="num tabular">{f.number(r.features)}</td>
                        <td className="num tabular">{f.number(r.addresses)}</td>
                        <td className="num tabular">{f.bytes(r.bytes)}</td>
                        <td className="small">
                          {r.dumpDate ? f.mediumDate(r.dumpDate) : "—"}
                          {entry?.updatedAt && r.importedAt && new Date(entry.updatedAt) > new Date(r.importedAt) && <span className="badge warn">{t("newerData")}</span>}
                        </td>
                        <td>
                          <Switch
                            checked={r.autoUpdate}
                            disabled={!admin || !reachable}
                            label={t("autoUpdate")}
                            onChange={async (autoUpdate) => {
                              try {
                                await api(`/app/regions/${encodeURIComponent(r.id)}${query}`, { method: "PATCH", body: { autoUpdate } });
                              } catch (e) {
                                toast((e as Error).message, "error");
                              }
                              invalidate("/app/regions");
                              regionsReq.reload();
                            }}
                          />
                        </td>
                        <td className="row-actions">
                          {admin && (
                            <>
                              <button
                                className="icon-button small"
                                title={t("updateNow")}
                                disabled={rowBusy || !entry || r.serverStatus !== "active"}
                                onClick={() => entry && void install(entry, { server: r.server })}
                              >
                                <RefreshCw size={14} />
                              </button>
                              <button className="icon-button small danger" title={t("remove")} disabled={rowBusy || !reachable} onClick={() => setRemoving(r)}>
                                <Trash size={14} />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2 className="section-title">{t("catalog")}</h2>
            <div className="search-field small">
              <Search size={14} />
              <input className="text-field" placeholder={t("filterRegions")} value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            <button
              className="icon-button small"
              title={t("refreshCatalog")}
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await api("/app/catalog?refresh=1");
                  invalidate("/app/catalog");
                  catalogReq.reload();
                } catch (e) {
                  toast((e as Error).message, "error");
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <RefreshCw size={14} />
            </button>
          </div>
          <p className="small muted">{t("catalogHint")}</p>
          {catalogReq.loading && !catalogReq.data && (
            <p className="muted">
              <Spinner /> {t("loadingCatalog")}
            </p>
          )}
          {catalogReq.error && <p className="error-text">{catalogReq.error}</p>}
          <div className="catalog">
            {continents.map(([continent, regions]) => (
              <div key={continent} className="catalog-group">
                <h3>
                  {regions.find((r) => r.isContinent) ? (
                    <button className="continent-link" title={t("showContinent")} onClick={() => setSelected(regions.find((r) => r.isContinent)!)}>
                      {regions.find((r) => r.isContinent)!.name}
                    </button>
                  ) : (
                    continent
                  )}
                </h3>
                <div className="catalog-items">
                  {regions.map((r) => {
                    const s = status(r.id);
                    return (
                      <button key={r.id} className={`catalog-item ${s}${selected?.id === r.id ? " active" : ""}`} onClick={() => setSelected(r)}>
                        {!r.isContinent && <Flags codes={flagsOf.get(r.id) ?? []} max={2} count={false} />}
                        <span className="catalog-name">
                          {r.isContinent ? t("wholeContinent") : r.name}
                        </span>
                        <span className="small muted tabular">{r.bytes ? f.bytes(r.bytes) : ""}</span>
                        {s !== "available" && <span className={`region-dot${s === "busy" ? " busy" : ""}`} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {removing && (
        <ConfirmDialog
          title={t("removeRegion")}
          text={t("removeRegionHint", {
            name: several ? `${removing.name} (${removing.server === LOCAL ? t("thisServer") : (removing.serverName ?? removing.server)})` : removing.name,
            size: f.bytes(removing.bytes),
          })}
          action={t("remove")}
          onConfirm={async () => {
            const query = removing.server === LOCAL ? "" : `?server=${encodeURIComponent(removing.server)}`;
            await api(`/app/regions/${encodeURIComponent(removing.id)}${query}`, { method: "DELETE" });
            invalidate("/app/regions");
            regionsReq.reload();
            toast(t("regionRemoved"));
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

/** The picked region, over the map: what it holds and how to install it. */
function RegionCard({
  region,
  installed,
  servers,
  busyOn,
  defaults,
  countries,
  flags,
  flagsOf,
  statusOf,
  onPick,
  onInstall,
  onClose,
}: {
  region: CatalogRegion;
  /** Its holders. */
  installed?: Region[];
  /** The servers to pick from (none: only this server, no picker). */
  servers: Server[];
  busyOn: (server: string) => boolean;
  defaults?: ServiceSettings["data"];
  /** For a continent: its countries, to pick one. */
  countries: CatalogRegion[];
  flags: string[];
  flagsOf: Map<string, string[]>;
  statusOf: (id: string) => Status;
  onPick: (r: CatalogRegion) => void;
  onInstall: (o: InstallOptions) => void;
  onClose: () => void;
}) {
  const { t, f } = useSettings();
  const { admin } = useApp();
  // Suggested: a connected server that doesn't hold it yet, the one with the smallest database.
  const [server, setServer] = useState(() => {
    const free = servers.filter((s) => s.ready && !installed?.some((r) => r.server === s.id));
    free.sort((a, b) => (a.databaseBytes ?? Infinity) - (b.databaseBytes ?? Infinity));
    return (installed?.length ? free[0]?.id : undefined) ?? LOCAL;
  });
  const here = installed?.find((r) => r.server === server);
  const busy = busyOn(server);
  const canRun = servers.length === 0 || (servers.find((s) => s.id === server)?.ready ?? false);
  const [languages, setLanguages] = useState((here?.languages ?? defaults?.languages ?? ["fr", "en"]).join(", "));
  const [houseNumbers, setHouseNumbers] = useState(here?.houseNumbers ?? defaults?.houseNumbers ?? true);
  // Rough: the database ends up ~5.5× the compressed dump with house numbers (Belgium: 0.45 GB → 2.5 GB).
  const estimate = region.bytes ? region.bytes * (houseNumbers ? 5.5 : 2) : null;
  return (
    <div className="region-card">
      <div className="region-card-head">
        <div>
          <h3>
            <Flags codes={flags} max={6} size={15} />
            {region.name}
          </h3>
          <span className="small muted">{region.path}</span>
        </div>
        <button className="icon-button small" aria-label={t("close")} onClick={onClose}>
          <X />
        </button>
      </div>
      <dl className="facts">
        <dt>{t("download")}</dt>
        <dd>{region.bytes ? f.bytes(region.bytes) : "—"}</dd>
        <dt>{t("dataFrom")}</dt>
        <dd>{region.updatedAt ? f.mediumDate(region.updatedAt) : "—"}</dd>
        {installed?.length ? (
          installed.map((r) => (
            <span key={r.server} style={{ display: "contents" }}>
              <dt>{servers.length ? (r.server === LOCAL ? t("thisServer") : (r.serverName ?? r.server)) : t("installed")}</dt>
              <dd>
                {f.bytes(r.bytes)} · {r.dumpDate ? f.mediumDate(r.dumpDate) : r.importedAt ? f.relative(r.importedAt, t) : ""}
              </dd>
            </span>
          ))
        ) : (
          estimate && (
            <>
              <dt>{t("estimatedSize")}</dt>
              <dd>≈ {f.bytes(estimate)}</dd>
            </>
          )
        )}
      </dl>
      {countries.length > 0 && (
        <>
          <p className="small muted">{t("continentCountries", { n: countries.length })}</p>
          <div className="country-chips">
            {countries.map((c) => (
              <button key={c.id} className={`country-chip ${statusOf(c.id)}`} onClick={() => onPick(c)} title={c.bytes ? f.bytes(c.bytes) : undefined}>
                {statusOf(c.id) !== "available" && <span className={`region-dot${statusOf(c.id) === "busy" ? " busy" : ""}`} />}
                <Flags codes={flagsOf.get(c.id) ?? []} max={2} size={11} count={false} />
                {c.name}
              </button>
            ))}
          </div>
        </>
      )}
      {admin && (
        <>
          {servers.length > 0 && (
            <label className="field">
              {t("installOn")}
              <select className="text-field" value={server} onChange={(e) => setServer(e.target.value)}>
                {servers.map((s) => (
                  <option key={s.id} value={s.id} disabled={!s.ready}>
                    {s.name}
                    {s.databaseBytes ? ` · ${f.bytes(s.databaseBytes)}` : ""}
                    {!s.ready ? ` · ${t("serverOffline")}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            {t("keepLanguages")}
            <input className="text-field" value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="fr, en, de, nl" />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={houseNumbers} onChange={(e) => setHouseNumbers(e.target.checked)} />
            {t("includeHouseNumbers")}
          </label>
          <button
            className="primary-button"
            disabled={busy || !canRun}
            onClick={() => onInstall({ languages: languages.split(/[\s,]+/).filter((l) => /^[a-z]{2,3}$/.test(l)), houseNumbers, server })}
          >
            {here ? <RefreshCw size={14} /> : <Download size={14} />}
            {busy ? t("importing") : here ? t("updateNow") : t("install")}
          </button>
          {region.isContinent && <p className="small muted">{t("continentHint")}</p>}
        </>
      )}
    </div>
  );
}
