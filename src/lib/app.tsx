// What every part of the signed-in app can reach: the user, navigation, the imports. The shell
// (sidebar, panel, search, settings, sign-out) is useShell() from @paulbayfield/ui.

import { createContext, useContext } from "react";
import type { Job, Me, ServerInfo } from "./api";
import type { Route } from "./router";

export interface AppContextValue {
  me: Me;
  setMe: (me: Me) => void;
  admin: boolean;
  server: ServerInfo | undefined;
  route: Route;
  navigate: (route: Route, replace?: boolean) => void;
  /** Recent imports, newest first (refreshed every couple of seconds while one runs). */
  jobs: Job[] | undefined;
  reloadJobs: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside the app");
  return v;
}
