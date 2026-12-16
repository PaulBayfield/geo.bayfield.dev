// GeoPol's settings: the shared pages from @paulbayfield/ui, the service's pages (access, results,
// ranking, synonyms, blocklist, cache, data, nodes) and, for admins, Users. And GeoPol's own shortcuts,
// listed with the shared ones.

import {
  AboutPage,
  BarChart,
  Clock,
  Database,
  EyeOff,
  Info,
  Key,
  Keyboard,
  List,
  PreferencesPage,
  ProfilePage,
  SecurityPage,
  Share,
  ShortcutsPage,
  Shield,
  Sliders,
  Type,
  UserIcon,
  Users,
  type AppShortcut,
  type SettingsGroup,
} from "@paulbayfield/ui";
import type { AppContextValue } from "../../lib/app";
import { useSettings } from "../../lib/settings";
import { AboutRows, UsersPage } from "./AdminPages";
import { AccessPage, BlocklistPage, CachePage, DataPage, NodesSettingsPage, RankingPage, ResultsPage, SynonymsPage } from "./ServicePages";

export function useShortcuts(actions: { goTo: (n: number) => void; create?: () => void; refresh?: () => void }): AppShortcut[] {
  const { t } = useSettings();
  return [
    { keys: ["1"], label: t("overview"), key: ["1", "2", "3", "4", "5", "6", "7"], run: (k) => actions.goTo(Number(k)) },
    { keys: ["2"], label: t("regions") },
    { keys: ["3"], label: t("playground") },
    { keys: ["4"], label: t("customPlaces") },
    { keys: ["5"], label: t("apiKeys") },
    { keys: ["6"], label: t("docs") },
    { keys: ["7"], label: t("nodes") },
    { keys: ["N"], label: t("scNewKey"), key: "n", run: actions.create },
    { keys: ["R"], label: t("refresh"), key: "r", run: actions.refresh },
  ];
}

export function useSettingsPages({ me, server }: AppContextValue, shortcuts: AppShortcut[]): SettingsGroup[] {
  const { t } = useSettings();
  const provider = server?.oidc?.name;
  return [
    {
      label: t("settings"),
      items: [
        { id: "profile", label: t("profile"), icon: <UserIcon />, render: () => <ProfilePage provider={provider} /> },
        { id: "preferences", label: t("preferences"), icon: <Sliders />, render: () => <PreferencesPage appName={t("appName")} /> },
        { id: "security", label: t("security"), icon: <Shield />, render: () => <SecurityPage provider={provider} /> },
      ],
    },
    {
      label: t("service"),
      items: [
        { id: "access", label: t("access"), icon: <Key />, render: () => <AccessPage /> },
        { id: "results", label: t("results"), icon: <List />, render: () => <ResultsPage /> },
        { id: "ranking", label: t("ranking"), icon: <BarChart />, render: () => <RankingPage /> },
        { id: "synonyms", label: t("synonyms"), icon: <Type />, render: () => <SynonymsPage /> },
        { id: "blocklist", label: t("blocklist"), icon: <EyeOff />, render: () => <BlocklistPage /> },
        { id: "cache", label: t("cache"), icon: <Clock />, render: () => <CachePage /> },
        { id: "data", label: t("data"), icon: <Database />, render: () => <DataPage /> },
        { id: "nodes", label: t("nodes"), icon: <Share />, render: () => <NodesSettingsPage /> },
      ],
    },
    {
      label: t("appName"),
      items: [
        { id: "shortcuts", label: t("shortcuts"), icon: <Keyboard />, render: () => <ShortcutsPage shortcuts={shortcuts} panel /> },
        ...(me.role === "admin" ? [{ id: "users", label: t("users"), icon: <Users />, render: () => <UsersPage /> }] : []),
        {
          id: "about",
          label: t("about"),
          icon: <Info />,
          render: () => (
            <AboutPage appName={t("appName")} description={t("aboutText")} repo="PaulBayfield/geo.bayfield.dev">
              <AboutRows />
            </AboutPage>
          ),
        },
      ],
    },
  ];
}
