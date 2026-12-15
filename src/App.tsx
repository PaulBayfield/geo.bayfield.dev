import { useEffect, useState } from "react";
import { AppShell, Plus, RefreshButton, SignIn, ToastProvider, invalidate, refreshLive, useApi, useAuth } from "@paulbayfield/ui";
import { isAdmin, type Job, type Me, type ServerInfo } from "./lib/api";
import { AppContext, type AppContextValue } from "./lib/app";
import { PAGES, useRouter } from "./lib/router";
import { SettingsProvider, useSettings } from "./lib/settings";
import { GeoSidebar } from "./components/Sidebar";
import { usePlaceLookup, useSearch } from "./components/search";
import { useSettingsPages, useShortcuts } from "./components/settings/pages";
import { ActivityPanel } from "./components/ActivityPanel";
import { OverviewPage } from "./components/OverviewPage";
import { RegionsPage } from "./components/RegionsPage";
import { PlaygroundPage } from "./components/PlaygroundPage";
import { KeysPage } from "./components/KeysPage";
import { DocsPage } from "./components/DocsPage";
import { PlacesPage } from "./components/PlacesPage";
import { NodesPage } from "./components/NodesPage";

export default function App() {
  return (
    <SettingsProvider>
      <ToastProvider>
        <SignedIn />
      </ToastProvider>
    </SettingsProvider>
  );
}

function SignedIn() {
  const { t } = useSettings();
  const router = useRouter();
  const { me, setMe, reload, signOut, signinError } = useAuth<Me>();

  if (me === undefined) return <div className="splash" />;
  if (me === null) return <SignIn appName={t("appName")} tagline={t("signInTagline")} error={signinError} onSignedIn={reload} />;
  return <Shell me={me} setMe={setMe} router={router} signOut={signOut} />;
}

function Shell({ me, setMe, router, signOut }: { me: Me; setMe: (me: Me) => void; router: ReturnType<typeof useRouter>; signOut: () => void }) {
  const { t } = useSettings();
  const [creatingKey, setCreatingKey] = useState(false);
  const [creatingPlace, setCreatingPlace] = useState(false);
  const server = useApi<ServerInfo>("/app/server").data;
  const jobsReq = useApi<Job[]>("/app/jobs", true);
  const admin = isAdmin(me);
  const r = router.route;

  // While an import runs, follow it closely.
  const active = (jobsReq.data ?? []).some((j) => j.status === "running" || j.status === "queued");
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      invalidate("/app/jobs");
      jobsReq.reload();
    }, 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const value: AppContextValue = {
    me,
    setMe,
    admin,
    server,
    route: r,
    navigate: router.navigate,
    jobs: jobsReq.data,
    reloadJobs: () => {
      invalidate("/app/jobs");
      jobsReq.reload();
    },
  };

  // N: a new place on the Places page, else a new API key (admins).
  const create = !admin
    ? undefined
    : r.name === "places"
      ? () => setCreatingPlace(true)
      : () => {
          router.navigate({ name: "keys" });
          setCreatingKey(true);
        };
  const shortcuts = useShortcuts({
    goTo: (n) => router.navigate({ name: PAGES[n - 1] }),
    create,
    refresh: r.name === "overview" ? refreshLive : undefined,
  });
  const settingsPages = useSettingsPages(value, shortcuts);
  const search = useSearch(value);
  const lookup = usePlaceLookup(value);

  const titles = { overview: t("overview"), regions: t("regions"), playground: t("playground"), places: t("customPlaces"), keys: t("apiKeys"), docs: t("docs"), nodes: t("nodes") };
  const actions =
    r.name === "keys" && admin ? (
      <button className="text-button" title={`${t("newKey")} (N)`} onClick={() => setCreatingKey(true)}>
        <Plus size={14} />
        <span className="hide-mobile">{t("newKey")}</span>
      </button>
    ) : r.name === "places" && admin ? (
      <button className="text-button" title={`${t("newPlace")} (N)`} onClick={() => setCreatingPlace(true)}>
        <Plus size={14} />
        <span className="hide-mobile">{t("newPlace")}</span>
      </button>
    ) : r.name === "overview" ? (
      <RefreshButton />
    ) : null;

  return (
    <AppContext.Provider value={value}>
      <AppShell
        user={me}
        signOut={signOut}
        version={server?.version && server.version !== "dev" ? server.version : __APP_VERSION__}
        title={titles[r.name]}
        loading={jobsReq.loading && !jobsReq.data}
        actions={actions}
        sidebar={<GeoSidebar />}
        panel={<ActivityPanel />}
        search={search}
        searchLookup={lookup}
        settings={settingsPages}
        shortcuts={shortcuts}
        contentClassName={r.name === "playground" ? "full-bleed" : undefined}
        location={r}
      >
        {r.name === "overview" && <OverviewPage />}
        {r.name === "regions" && <RegionsPage />}
        {r.name === "playground" && <PlaygroundPage />}
        {r.name === "places" && <PlacesPage creating={creatingPlace} setCreating={setCreatingPlace} />}
        {r.name === "keys" && <KeysPage creating={creatingKey} setCreating={setCreatingKey} />}
        {r.name === "docs" && <DocsPage />}
        {r.name === "nodes" && <NodesPage />}
      </AppShell>
    </AppContext.Provider>
  );
}
