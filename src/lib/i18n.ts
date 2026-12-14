// UI strings (English / French) and date, size and number formats.

const en = {
  appName: "GeoPol",
  signInTagline:
    "Self-hosted geocoding: autocomplete, search and reverse geocoding on OpenStreetMap data.",
  signInWith: "Continue with {name}",
  devSignIn: "Development sign-in",
  // Navigation
  overview: "Overview",
  regions: "Regions",
  playground: "Playground",
  apiKeys: "API keys",
  docs: "API docs",
  settings: "Settings",
  service: "Service",
  search: "Search",
  searchPlaceholder: "Search pages, regions, places, settings…",
  toggleSidebar: "Toggle sidebar",
  togglePanel: "Toggle side panel",
  signOut: "Sign out",
  pages: "Pages",
  places: "Places",
  noResults: "No results",
  loading: "Loading…",
  close: "Close",
  cancel: "Cancel",
  create: "Create",
  delete: "Delete",
  edit: "Edit",
  remove: "Remove",
  save: "Save",
  saved: "Saved",
  done: "Done",
  copy: "Copy",
  copied: "Copied",
  download: "Download",
  name: "Name",
  never: "never",
  days: "days",
  language: "Language",
  installedRegions: "Installed regions",
  noRegionsShort: "None yet: add one",
  installing: "installing",
  // Overview
  welcome: "Welcome to GeoPol",
  welcomeHint:
    "Pick the countries to serve: GeoPol downloads their OpenStreetMap data and answers geocoding requests within minutes.",
  chooseRegions: "Choose regions",
  database: "Database",
  requestsToday: "Requests today",
  ofTotal: "of {n}",
  placesHint: "{features} named, {addresses} addresses",
  refresh: "Refresh",
  updatedAt: "Updated {time}",
  requestsLast7Days: "Last 7 days",
  requestsLast30Days: "Last 30 days",
  yesterdayN: "Yesterday: {n}",
  vsPrevious7: "vs the 7 days before",
  vsPrevious30: "vs the 30 days before",
  errorRate: "Error rate",
  errorRateHint: "{n} errors in 30 days, {r} refused",
  errorRateTitle:
    "Requests that failed on the server. Refused ones (bad parameters, key or rate) don't count.",
  usage: "Usage",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  usageDailyHint: "Last 30 days",
  usageWeeklyHint: "Last 26 weeks",
  usageMonthlyHint: "Last 12 months",
  total: "Total",
  averagePerDay: "Per day",
  averagePerWeek: "Per week",
  averagePerMonth: "Per month",
  peak: "Peak",
  errors: "Errors",
  rejected: "Refused",
  vsPrevious: "vs previous period",
  weekOf: "Week of {date}",
  soFar: "so far",
  noRequestsYet: "No requests in this period yet.",
  topKeys: "Top API keys",
  topKeysHint: "Last 30 days",
  withoutKey: "Without a key",
  deletedKey: "Deleted key",
  share: "Share",
  slowest: "Slowest",
  responseTimes: "Response times",
  responseTimesHint:
    "The last 1,000 requests per endpoint, since the server started.",
  endpoint: "Endpoint",
  samples: "Requests",
  tryIt: "Try it",
  tryItHint: "Without a key while keys aren't required (Settings → Access).",
  openPlayground: "Open the playground",
  readDocs: "Read the API docs",
  // Regions
  region: "Region",
  features: "Named places",
  addresses: "Addresses",
  size: "Size",
  dataFrom: "Data from",
  autoUpdate: "Auto-update",
  updateNow: "Update now",
  install: "Install",
  installed: "Installed",
  importing: "Importing",
  clickCountry: "Click a country to install it",
  noRegions:
    "No region installed yet: click a country on the map, or pick one in the catalog below.",
  noHouseNumbers: "without house numbers",
  newerData: "newer data available",
  catalog: "Catalog",
  catalogHint:
    "OpenStreetMap data prepared by GraphHopper for Photon, refreshed weekly. Sizes are downloads: the database takes about five times more with house numbers.",
  filterRegions: "Filter regions",
  refreshCatalog: "Refresh the catalog",
  loadingCatalog: "Reading the catalog…",
  wholeContinent: "Whole continent",
  showContinent: "Show this continent's countries on the map",
  continentCountries:
    "{n} countries in the catalog, highlighted on the map: install them one by one, or the whole continent at once.",
  estimatedSize: "Estimated size",
  keepLanguages: "Languages to keep",
  includeHouseNumbers: "Include house numbers",
  continentHint:
    "A whole continent is a big download and takes hours to import: countries are usually enough.",
  importQueued: "{name}: import queued",
  removeRegion: "Remove region",
  removeRegionHint:
    "Removes {name} and frees {size}. Its places stop answering at once; you can install it again later.",
  regionRemoved: "Region removed",
  // Activity
  activity: "Imports",
  noJobs: "No imports yet.",
  jobsHint: "Recent imports: {n}.",
  jobInstall: "Install",
  jobUpdate: "Update",
  jobOn: "on {name}",
  server: "Server",
  thisServer: "This server",
  installOn: "Install on",
  serverOffline: "not connected",
  serverSuspended: "suspended",
  jobCounts: "{features} named · {addresses} addresses",
  job_queued: "Queued",
  job_running: "Running",
  job_done: "Done",
  job_failed: "Failed",
  job_cancelled: "Cancelled",
  phase_download: "downloading",
  phase_rows: "reading the data",
  phase_indexes: "building indexes",
  phase_swap: "switching over",
  phase_done: "done",
  // Playground
  mode_autocomplete: "Autocomplete",
  mode_search: "Search",
  mode_reverse: "Reverse",
  playgroundPlaceholder: "Type an address, a place, a city…",
  reverseHint: "Click the map to see what's there.",
  biasToMap: "Favour the map's area",
  defaultLanguage: "Default language",
  tookMs: "{ms} ms",
  showJson: "Show JSON",
  hideJson: "Hide JSON",
  // Layers and endpoints
  layer_house: "Address / place",
  layer_street: "Street",
  layer_locality: "Locality",
  layer_district: "District",
  layer_city: "City",
  layer_county: "County",
  layer_state: "State",
  layer_country: "Country",
  layer_other: "Other",
  endpoint_autocomplete: "Autocomplete",
  endpoint_search: "Search",
  endpoint_reverse: "Reverse",
  endpoint_photon: "Photon-compatible",
  // Keys
  keysRequiredAll: "An API key is required on every endpoint.",
  keysRequiredSome: "An API key is required for: {list}.",
  keysOptional:
    "API keys are optional: the API answers without one (with per-IP limits). Keys get their own limits and usage stats.",
  changeAccess: "Change",
  noKeys: "No API keys yet",
  noKeysHint:
    "Create one per app or site that calls GeoPol, with its own limits.",
  newKey: "New key",
  editKey: "Edit key",
  createKey: "Create key",
  key: "Key",
  scopes: "Endpoints",
  allEndpoints: "all",
  limits: "Limits",
  today: "Today",
  last30Days: "30 days",
  lastUsed: "Last used",
  enabled: "Enabled",
  expired: "expired",
  expires: "Expires",
  expiresOn: "expires {when}",
  perMinute: "{n}/min",
  perDay: "{n}/day",
  perMinuteShort: "per minute",
  nSites: "{n} sites",
  oneSite: "1 site",
  nIps: "{n} IPs",
  oneIp: "1 IP",
  keyCreated: "Key created",
  keyCreatedHint:
    "Copy it now: it won't be shown again (the server only keeps a fingerprint of it).",
  deleteKey: "Delete key",
  deleteKeyHint: "{name} stops working at once.",
  keyNamePlaceholder: "gps.bayfield.dev",
  scopesHint: "None ticked: every endpoint.",
  ratePerMinute: "Requests per minute",
  dailyQuota: "Daily quota",
  defaultValue: "Default",
  unlimited: "Unlimited",
  allowedSites: "Allowed websites",
  allowedSitesHint: "For keys used in a browser: one per line. Empty: any.",
  allowedIps: "Allowed IP addresses",
  allowedIpsHint: "For server-side keys: one per line. Empty: any.",
  // Docs
  docsAuth: "Authentication",
  docsAuthText:
    "Send your API key in the X-API-Key header (or ?api_key= from a browser). Whether a key is required is set in Settings → Access.",
  docsErrors:
    'Errors come back as {"error": "…"} with a status: 400 bad parameters, 401 missing or invalid key, 403 key not allowed here, 429 too many requests.',
  docsAutocomplete:
    "Results as someone types: the last word may be unfinished, typos are forgiven, nearby places come first when lat and lon are given.",
  docsSearch:
    "Whole-word search, with the same filters. Use it for full addresses and batch geocoding.",
  docsReverse:
    "What's at a point: the nearest address and street within the radius, then the areas the point is in (district, city, county, state, country).",
  docsResult: "Results",
  docsPhoton: "Photon-compatible endpoints",
  docsPhotonText:
    "The same answers in Photon's GeoJSON, so apps using Photon only change their URL.",
  docsPhotonParams:
    "Parameters: q, limit, lat, lon, lang, layer (repeatable), osm_tag (key, key:value, !key), bbox. Reverse: lat, lon, radius in kilometres, limit, lang, layer.",
  docsStatus: "Status",
  docsStatusText:
    "The regions served and whether a key is required. No key needed.",
  docsAttribution:
    "Data © OpenStreetMap contributors (ODbL), prepared by GraphHopper for Photon. Show the attribution where results are displayed.",
  parameter: "Parameter",
  description: "Description",
  p_q: "What was typed (required).",
  p_limit: "How many results (default and maximum in Settings → Results).",
  p_near: "Favour results near this point.",
  p_lang:
    "Language of names and addresses (fr, en, de…), when the region keeps it.",
  p_layers:
    "Only these layers: house, street, locality, district, city, county, state, country, other (comma-separated).",
  p_countries: "Only these countries: ISO codes, comma-separated (fr,be).",
  p_bbox: "Only inside this box: west,south,east,north.",
  p_tags:
    "OpenStreetMap tags: amenity, amenity:restaurant, !highway (comma-separated).",
  p_point: "The point (required).",
  p_radius: "How far to look for an address or a street, in metres.",
  // Settings: service
  access: "Access",
  accessHint:
    "Who may call the API, and how often. Changes apply to the next request.",
  requireKey: "Require an API key",
  requireKeyHint: "Off: the API answers anyone, within the per-IP limit below.",
  requireKeyFor: "Or only for",
  requireKeyForHint:
    "Require a key on some endpoints only (when the switch above is off).",
  rateLimits: "Rate limits",
  ipPerMinute: "Without a key",
  ipPerMinuteHint: "Requests per minute per IP address (0: unlimited).",
  keyPerMinute: "With a key",
  keyPerMinuteHint:
    "Requests per minute per key, unless the key sets its own (0: unlimited).",
  corsOrigins: "Websites allowed to call the API",
  corsOriginsHint:
    "For browsers (CORS): * for any, or https://example.com, comma-separated. Server-to-server calls aren't affected.",
  results: "Results",
  resultsHint:
    "What answers contain by default. Requests can ask for other values within these bounds.",
  defaultLimit: "Default number of results",
  maxLimit: "Maximum number of results",
  maxLimitHint: "Higher requested limits are capped.",
  defaultLanguageHint: "When a request has no lang (fr, en, de…).",
  reverseRadius: "Reverse radius",
  reverseRadiusHint:
    "How far reverse geocoding looks for an address or a street, by default.",
  enabledLayers: "Layers",
  enabledLayersHint:
    "The kinds of places answers include unless a request asks for others.",
  ranking: "Ranking",
  rankingHint:
    "How results are ordered. Try a change in the playground: it applies at once.",
  wImportance: "Importance",
  wImportanceHint:
    "How much well-known places (capitals, landmarks) come first.",
  wPrefix: "Name starts with what's typed",
  wPrefixHint: '"br" → Brussels before "Rue de Bruges".',
  wNameMatch: "Words in the name",
  wNameMatchHint:
    "Every word typed in the name itself, not only in the address.",
  wNear: "Nearness",
  wNearHint: "When a request gives lat and lon.",
  nearKm: "Nearness fades over",
  nearKmHint: "Beyond this distance, being near barely counts.",
  data: "Data",
  dataHint: "Defaults for new imports, and automatic updates.",
  keepLanguagesHint:
    "Names and addresses in these languages are kept besides each place's own name (fr, en, de, nl…). More languages, bigger database.",
  houseNumbersHint:
    "Most of the data. Off: streets, places and points of interest only (about a third of the size).",
  updateEvery: "Update regions every",
  updateEveryHint:
    "The dumps are refreshed weekly. 0: only when you click Update.",
  dumpServer: "Download server",
  dumpServerHint:
    "Where the Photon dumps come from: GraphHopper's server, or a mirror with the same folders (continent/country/photon-dump-…). The catalog is read again when it changes.",
  dumpVersion: "Dump version",
  dumpVersionHint:
    "Photon's dump format (1.0). Change it only when the catalog moves to a new one.",
  // Settings: account (as in the other apps)
  profile: "Profile",
  profileHint: "Your account on this GeoPol server.",
  preferences: "Preferences",
  preferencesHint: "How the dashboard looks, kept on this device.",
  security: "Security",
  securityHint:
    "You sign in with {name}, which also handles two-factor authentication. These are the devices signed in to GeoPol.",
  shortcuts: "Shortcuts",
  users: "Users",
  about: "About",
  username: "Username",
  usernameHint: "Your account name, from single sign-on.",
  nameLabel: "Name",
  displayName: "Name",
  emailLabel: "Email",
  emailHint: "Used to match your single sign-on account.",
  deleteAccount: "Delete account",
  deleteAccountHint:
    "Removes your dashboard account. The regions and API keys stay. This can't be undone.",
  typeToConfirm: "Type {word} to confirm",
  appearance: "Appearance",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  themeRosepine: "Rosé Pine",
  themeRosepineDawn: "Rosé Pine Dawn",
  manageThemes: "Create and edit themes",
  manageThemesHint:
    "Your own themes are made on prefs.bayfield.dev and show up in every app.",
  languageLabel: "Language",
  automatic: "Automatic",
  prefsTitle: "Shared with my other apps",
  prefsLabel: "Theme and language",
  prefsHint:
    "Follow what you choose in any bayfield.dev app, here and on your other devices.",
  prefsConnected: "Synced with prefs.bayfield.dev as {email}.",
  prefsApprove:
    "Approve it in the browser that just opened, then come back here.",
  prefsOffline:
    "prefs.bayfield.dev can't be reached right now: changes will be sent later.",
  prefsConnect: "Connect",
  prefsDisconnect: "Disconnect",
  sessions: "Signed-in devices",
  thisDevice: "This device",
  lastActiveAt: "Active {when}",
  signOutDevice: "Sign out",
  sessionsProtected:
    "A session opened less than 72 hours ago can't sign out older ones. Use one of your older devices, or try again later.",
  sessionDuration: "Stay signed in on this device",
  sessionDurationHint:
    "How long without activity before signing in again, up to {days} days after signing in. Pick a short duration on a shared computer.",
  sessionDay: "{count} day",
  sessionDays: "{count} days",
  signOutOthers: "Sign out other devices",
  usersHint:
    "Everyone with a dashboard account. Admins manage regions, keys and settings; the others can look.",
  adminsFromGroups:
    "Admins are the members of the admin groups in {name}, updated at each sign-in.",
  you: "you",
  role: "Role",
  role_user: "Viewer",
  role_admin: "Admin",
  roleHint_user: "Sees the dashboard and uses the playground.",
  roleHint_admin: "Also manages regions, API keys, settings and users.",
  pending: "Not signed in yet",
  pendingHint: "Claimed by the first sign-in with this email or username.",
  lastSeen: "Last seen {when}",
  neverSeen: "Never signed in",
  signOutEverywhere: "Sign out everywhere",
  deleteUser: "Delete user",
  deleteUserConfirm: "Deletes {name}'s dashboard account.",
  newUser: "New user",
  newUserHint:
    "They sign in with {name}: the account is claimed by the first sign-in with this email or username.",
  userCreated: "User created",
  version: "Version {version}",
  updateShort: "Update available",
  aboutText:
    "Self-hosted geocoding: autocomplete, search and reverse geocoding on OpenStreetMap data, on PostGIS.",
  updates: "Updates",
  updateCheckOff: "Update checks are turned off on this server (UPDATE_CHECK).",
  checkingUpdates: "Checking for updates…",
  updateAvailable: "GeoPol {version} is available.",
  updateCheckFailed: "Couldn't check for updates.",
  upToDate: "You're on the latest version.",
  noReleases: "No releases published yet.",
  updateHowTo: "Pull the latest image and restart to update.",
  lastChecked: "checked {when}",
  whatsNew: "What's new",
  checkForUpdates: "Check for updates",
  allVersions: "All versions",
  releaseNotes: "Releases",
  mapData: "Map data",
  mapDataText:
    "© OpenStreetMap contributors (ODbL), prepared by GraphHopper for Photon. Base maps © CARTO.",
  sourceCode: "Source code",
  // Shortcuts
  scSearch: "Search",
  scNewKey: "New API key",
  scSidebar: "Toggle sidebar",
  scPanel: "Toggle side panel",
  scClose: "Close / cancel",
  // Relative times
  justNow: "just now",
  minutesAgo: "{n} min ago",
  hoursAgo: "{n} h ago",
  daysAgo: "{n} days ago",
  customPlaces: "Custom places",
  customPlacesHint:
    "Places of your own (a venue, an office, a nickname for somewhere): every endpoint finds them like the imported ones, and region updates never touch them.",
  newPlace: "New place",
  editPlace: "Edit place",
  deletePlace: "Delete this place?",
  deletePlaceHint: "“{name}” won't be found any more.",
  noPlaces: "No custom places yet",
  noPlacesHint:
    "Add a place that OpenStreetMap doesn't have, or a name people use for one it does.",
  filterPlaces: "Filter places",
  category: "Category",
  address: "Address",
  importance: "Importance",
  importanceHint:
    "How high it ranks against other matches (cities are around 0.6, a shop around 0.1).",
  updated: "Updated",
  pickOnMap: "Click the map to place it",
  latitude: "Latitude",
  longitude: "Longitude",
  altNames: "Other names",
  altNamesPlaceholder: "HQ, the office",
  altNamesHint: "Comma-separated: searching any of them finds the place.",
  layer: "Layer",
  street: "Street",
  housenumber: "Number",
  postcode: "Postcode",
  city: "City",
  countryCode: "Country",
  note: "Note",
  notePlaceholder: "Only shown here",
  defaultFormat: "Answer format",
  defaultFormatHint:
    "What /v1/… returns when a request doesn't ask (?format=). The Photon endpoints always answer in Photon's format.",
  format_geopol: "GeoPol",
  format_geojson: "GeoJSON",
  format_photon: "Photon (GeoJSON)",
  format_compact: "Compact",
  format_geopol_doc:
    "The default: { results: [...] } with the label, address parts, point, extent and OSM id (see above).",
  format_geojson_doc:
    "A GeoJSON FeatureCollection: one Point per result, GeoPol's fields as its properties, the extent as its bbox.",
  format_photon_doc: "Photon's GeoJSON, exactly as /api answers.",
  format_compact_doc:
    "Only the id, layer, label and point (and distance for reverse): the smallest answer, for autocomplete lists.",
  synonyms: "Synonyms",
  synonymsHint:
    "Words that mean the same in a query: typing one finds places named with any of them. Applies at once.",
  synonymGroups: "Groups",
  synonymGroupsHint:
    "One group per line, words separated by commas. Single words only; accents and case don't matter.",
  blocklist: "Blocklist",
  blocklistHint:
    "Results no endpoint returns, whatever the query: wrong data, duplicates, places you'd rather not show. Applies at once.",
  blockedIds: "By id",
  blockedIdsHint:
    "OpenStreetMap ids as the API shows them (N for a node, W a way, R a relation; X for a custom place), one per line. The playground's Hide button adds them here.",
  blockedNames: "By name",
  blockedNamesHint:
    "One pattern per line, matched against the whole name; * stands for anything (“*test*”). Accents and case don't matter.",
  hideResult: "Hide",
  hideResultHint: "Add to the blocklist: no endpoint returns it any more",
  resultHidden: "{id} added to the blocklist",
  cache: "Cache",
  cacheHint:
    "Identical requests within a few minutes get the answer already computed, from memory. Access checks, limits and usage counts still apply.",
  cacheEnabled: "Cache answers",
  cacheEnabledHint:
    "Responses carry an X-Cache header (HIT or MISS). Emptied whenever settings, custom places, the blocklist or the regions change.",
  cacheTtl: "Keep answers for",
  cacheTtlHint: "How long an answer is reused.",
  cacheMax: "Answers kept",
  cacheMaxHint:
    "At most this many (the least recently used go first). A few thousand use a few megabytes.",
  cacheStats: "Usage",
  cacheEntries: "answers in memory",
  cacheHitRate: "hit rate",
  cacheHits: "hits",
  cacheMisses: "misses",
  cacheSince: "Counters reset {when}",
  cacheClearHint: "Empties the cache and resets the counters.",
  cacheClear: "Empty the cache",
  cacheCleared: "Cache emptied",
  p_format:
    "Answer format: geopol (default), geojson, photon or compact. See Formats below.",
  docsFormats: "Formats",
  docsFormatsText:
    "The /v1/ endpoints answer in GeoPol's format unless ?format= asks for another (the server's default is set in Settings → Results).",
  docsCache: "Caching",
  docsCacheText:
    "Identical requests within a few minutes are answered from memory: the X-Cache header says HIT or MISS. Every request still counts towards limits and quotas.",
  placeAccess: "Who finds it",
  placePublic: "Everyone (any key, or none)",
  placeKeysOnly: "Only some API keys",
  placeNoKeys: "No API keys yet: create one first.",
  placeAccessHint:
    "A private place is left out of the answers to requests made without one of its keys, as if it didn't exist. The playground always shows it.",
  privatePlaceHint: "Private: only some API keys find it",
  oneKeyOnly: "1 key",
  nKeysOnly: "{n} keys",
};

export type StringKey = keyof typeof en;

const fr: Record<StringKey, string> = {
  appName: "GeoPol",
  signInTagline:
    "Géocodage auto-hébergé : autocomplétion, recherche et géocodage inverse sur les données OpenStreetMap.",
  signInWith: "Continuer avec {name}",
  devSignIn: "Connexion de développement",
  overview: "Vue d'ensemble",
  regions: "Régions",
  playground: "Bac à sable",
  apiKeys: "Clés d'API",
  docs: "Documentation de l'API",
  settings: "Réglages",
  service: "Service",
  search: "Rechercher",
  searchPlaceholder: "Rechercher des pages, régions, lieux, réglages…",
  toggleSidebar: "Afficher / masquer la barre latérale",
  togglePanel: "Afficher / masquer le panneau latéral",
  signOut: "Se déconnecter",
  pages: "Pages",
  places: "Lieux",
  noResults: "Aucun résultat",
  loading: "Chargement…",
  close: "Fermer",
  cancel: "Annuler",
  create: "Créer",
  delete: "Supprimer",
  edit: "Modifier",
  remove: "Retirer",
  save: "Enregistrer",
  saved: "Enregistré",
  done: "Terminé",
  copy: "Copier",
  copied: "Copié",
  download: "Téléchargement",
  name: "Nom",
  never: "jamais",
  days: "jours",
  language: "Langue",
  installedRegions: "Régions installées",
  noRegionsShort: "Aucune : en ajouter une",
  installing: "installation",
  welcome: "Bienvenue sur GeoPol",
  welcomeHint:
    "Choisissez les pays à servir : GeoPol télécharge leurs données OpenStreetMap et répond aux requêtes de géocodage en quelques minutes.",
  chooseRegions: "Choisir des régions",
  database: "Base de données",
  requestsToday: "Requêtes aujourd'hui",
  ofTotal: "sur {n}",
  placesHint: "{features} nommés, {addresses} adresses",
  refresh: "Actualiser",
  updatedAt: "Mis à jour {time}",
  requestsLast7Days: "7 derniers jours",
  requestsLast30Days: "30 derniers jours",
  yesterdayN: "Hier : {n}",
  vsPrevious7: "par rapport aux 7 jours précédents",
  vsPrevious30: "par rapport aux 30 jours précédents",
  errorRate: "Taux d'erreur",
  errorRateHint: "{n} erreurs en 30 jours, {r} refusées",
  errorRateTitle:
    "Les requêtes en échec côté serveur. Les refus (paramètres, clé ou débit) ne comptent pas.",
  usage: "Utilisation",
  daily: "Jour",
  weekly: "Semaine",
  monthly: "Mois",
  usageDailyHint: "30 derniers jours",
  usageWeeklyHint: "26 dernières semaines",
  usageMonthlyHint: "12 derniers mois",
  total: "Total",
  averagePerDay: "Par jour",
  averagePerWeek: "Par semaine",
  averagePerMonth: "Par mois",
  peak: "Pic",
  errors: "Erreurs",
  rejected: "Refusées",
  vsPrevious: "par rapport à la période précédente",
  weekOf: "Semaine du {date}",
  soFar: "en cours",
  noRequestsYet: "Aucune requête sur cette période pour l'instant.",
  topKeys: "Clés d'API les plus utilisées",
  topKeysHint: "30 derniers jours",
  withoutKey: "Sans clé",
  deletedKey: "Clé supprimée",
  share: "Part",
  slowest: "Plus lent",
  responseTimes: "Temps de réponse",
  responseTimesHint:
    "Les 1 000 dernières requêtes par point d'accès, depuis le démarrage du serveur.",
  endpoint: "Point d'accès",
  samples: "Requêtes",
  tryIt: "Essayer",
  tryItHint: "Sans clé tant qu'elles ne sont pas exigées (Réglages → Accès).",
  openPlayground: "Ouvrir le bac à sable",
  readDocs: "Lire la documentation",
  region: "Région",
  features: "Lieux nommés",
  addresses: "Adresses",
  size: "Taille",
  dataFrom: "Données du",
  autoUpdate: "Mise à jour auto",
  updateNow: "Mettre à jour",
  install: "Installer",
  installed: "Installée",
  importing: "Import en cours",
  clickCountry: "Cliquez un pays pour l'installer",
  noRegions:
    "Aucune région installée : cliquez un pays sur la carte, ou choisissez-en une dans le catalogue ci-dessous.",
  noHouseNumbers: "sans numéros",
  newerData: "données plus récentes",
  catalog: "Catalogue",
  catalogHint:
    "Données OpenStreetMap préparées par GraphHopper pour Photon, mises à jour chaque semaine. Les tailles sont celles des téléchargements : la base prend environ cinq fois plus avec les numéros.",
  filterRegions: "Filtrer les régions",
  refreshCatalog: "Actualiser le catalogue",
  loadingCatalog: "Lecture du catalogue…",
  wholeContinent: "Tout le continent",
  showContinent: "Voir les pays de ce continent sur la carte",
  continentCountries:
    "{n} pays dans le catalogue, en surbrillance sur la carte : installez-les un par un, ou tout le continent d'un coup.",
  estimatedSize: "Taille estimée",
  keepLanguages: "Langues à garder",
  includeHouseNumbers: "Inclure les numéros",
  continentHint:
    "Un continent entier est un gros téléchargement et prend des heures à importer : les pays suffisent généralement.",
  importQueued: "{name} : import en file d'attente",
  removeRegion: "Retirer la région",
  removeRegionHint:
    "Retire {name} et libère {size}. Ses lieux ne répondent plus aussitôt ; vous pourrez la réinstaller.",
  regionRemoved: "Région retirée",
  activity: "Imports",
  noJobs: "Aucun import pour l'instant.",
  jobsHint: "Imports récents : {n}.",
  jobInstall: "Installation",
  jobUpdate: "Mise à jour",
  jobOn: "sur {name}",
  server: "Serveur",
  thisServer: "Ce serveur",
  installOn: "Installer sur",
  serverOffline: "non connecté",
  serverSuspended: "suspendu",
  jobCounts: "{features} nommés · {addresses} adresses",
  job_queued: "En attente",
  job_running: "En cours",
  job_done: "Terminé",
  job_failed: "Échec",
  job_cancelled: "Annulé",
  phase_download: "téléchargement",
  phase_rows: "lecture des données",
  phase_indexes: "construction des index",
  phase_swap: "bascule",
  phase_done: "terminé",
  mode_autocomplete: "Autocomplétion",
  mode_search: "Recherche",
  mode_reverse: "Inverse",
  playgroundPlaceholder: "Tapez une adresse, un lieu, une ville…",
  reverseHint: "Cliquez sur la carte pour voir ce qui s'y trouve.",
  biasToMap: "Favoriser la zone de la carte",
  defaultLanguage: "Langue par défaut",
  tookMs: "{ms} ms",
  showJson: "Voir le JSON",
  hideJson: "Masquer le JSON",
  layer_house: "Adresse / lieu",
  layer_street: "Rue",
  layer_locality: "Lieu-dit",
  layer_district: "Quartier",
  layer_city: "Ville",
  layer_county: "Département / comté",
  layer_state: "Région / État",
  layer_country: "Pays",
  layer_other: "Autre",
  endpoint_autocomplete: "Autocomplétion",
  endpoint_search: "Recherche",
  endpoint_reverse: "Inverse",
  endpoint_photon: "Compatible Photon",
  keysRequiredAll: "Une clé d'API est exigée sur tous les points d'accès.",
  keysRequiredSome: "Une clé d'API est exigée pour : {list}.",
  keysOptional:
    "Les clés d'API sont facultatives : l'API répond sans (avec des limites par IP). Les clés ont leurs propres limites et statistiques.",
  changeAccess: "Modifier",
  noKeys: "Aucune clé d'API",
  noKeysHint:
    "Créez-en une par application ou site qui appelle GeoPol, avec ses propres limites.",
  newKey: "Nouvelle clé",
  editKey: "Modifier la clé",
  createKey: "Créer la clé",
  key: "Clé",
  scopes: "Points d'accès",
  allEndpoints: "tous",
  limits: "Limites",
  today: "Aujourd'hui",
  last30Days: "30 jours",
  lastUsed: "Dernière utilisation",
  enabled: "Activée",
  expired: "expirée",
  expires: "Expire le",
  expiresOn: "expire le {when}",
  perMinute: "{n}/min",
  perDay: "{n}/jour",
  perMinuteShort: "par minute",
  nSites: "{n} sites",
  oneSite: "1 site",
  nIps: "{n} IP",
  oneIp: "1 IP",
  keyCreated: "Clé créée",
  keyCreatedHint:
    "Copiez-la maintenant : elle ne sera plus affichée (le serveur n'en garde qu'une empreinte).",
  deleteKey: "Supprimer la clé",
  deleteKeyHint: "{name} cesse de fonctionner aussitôt.",
  keyNamePlaceholder: "gps.bayfield.dev",
  scopesHint: "Aucun coché : tous les points d'accès.",
  ratePerMinute: "Requêtes par minute",
  dailyQuota: "Quota quotidien",
  defaultValue: "Par défaut",
  unlimited: "Illimité",
  allowedSites: "Sites autorisés",
  allowedSitesHint:
    "Pour les clés utilisées dans un navigateur : un par ligne. Vide : tous.",
  allowedIps: "Adresses IP autorisées",
  allowedIpsHint: "Pour les clés côté serveur : une par ligne. Vide : toutes.",
  docsAuth: "Authentification",
  docsAuthText:
    "Envoyez votre clé dans l'en-tête X-API-Key (ou ?api_key= depuis un navigateur). L'obligation d'une clé se règle dans Réglages → Accès.",
  docsErrors:
    'Les erreurs reviennent en {"error": "…"} avec un statut : 400 paramètres invalides, 401 clé absente ou invalide, 403 clé non autorisée ici, 429 trop de requêtes.',
  docsAutocomplete:
    "Des résultats pendant la frappe : le dernier mot peut être incomplet, les fautes de frappe sont tolérées, les lieux proches passent en premier si lat et lon sont donnés.",
  docsSearch:
    "Recherche par mots entiers, avec les mêmes filtres. Pour les adresses complètes et le géocodage en lot.",
  docsReverse:
    "Ce qui se trouve à un point : l'adresse et la rue les plus proches dans le rayon, puis les zones qui le contiennent (quartier, ville, département, région, pays).",
  docsResult: "Résultats",
  docsPhoton: "Points d'accès compatibles Photon",
  docsPhotonText:
    "Les mêmes réponses au format GeoJSON de Photon : les applications qui utilisent Photon n'ont qu'à changer d'URL.",
  docsPhotonParams:
    "Paramètres : q, limit, lat, lon, lang, layer (répétable), osm_tag (clé, clé:valeur, !clé), bbox. Inverse : lat, lon, radius en kilomètres, limit, lang, layer.",
  docsStatus: "État",
  docsStatusText: "Les régions servies et si une clé est exigée. Sans clé.",
  docsAttribution:
    "Données © contributeurs OpenStreetMap (ODbL), préparées par GraphHopper pour Photon. Affichez l'attribution là où les résultats apparaissent.",
  parameter: "Paramètre",
  description: "Description",
  p_q: "Ce qui a été tapé (obligatoire).",
  p_limit: "Nombre de résultats (défaut et maximum dans Réglages → Résultats).",
  p_near: "Favoriser les résultats proches de ce point.",
  p_lang: "Langue des noms et adresses (fr, en, de…), si la région la garde.",
  p_layers:
    "Seulement ces couches : house, street, locality, district, city, county, state, country, other (séparées par des virgules).",
  p_countries:
    "Seulement ces pays : codes ISO séparés par des virgules (fr,be).",
  p_bbox: "Seulement dans ce cadre : ouest,sud,est,nord.",
  p_tags:
    "Tags OpenStreetMap : amenity, amenity:restaurant, !highway (séparés par des virgules).",
  p_point: "Le point (obligatoire).",
  p_radius: "Distance de recherche d'une adresse ou d'une rue, en mètres.",
  access: "Accès",
  accessHint:
    "Qui peut appeler l'API, et à quel rythme. Les changements s'appliquent à la requête suivante.",
  requireKey: "Exiger une clé d'API",
  requireKeyHint:
    "Désactivé : l'API répond à tous, dans la limite par IP ci-dessous.",
  requireKeyFor: "Ou seulement pour",
  requireKeyForHint:
    "Exiger une clé sur certains points d'accès seulement (si l'interrupteur ci-dessus est désactivé).",
  rateLimits: "Limites de débit",
  ipPerMinute: "Sans clé",
  ipPerMinuteHint: "Requêtes par minute et par adresse IP (0 : illimité).",
  keyPerMinute: "Avec une clé",
  keyPerMinuteHint:
    "Requêtes par minute et par clé, sauf si la clé fixe la sienne (0 : illimité).",
  corsOrigins: "Sites autorisés à appeler l'API",
  corsOriginsHint:
    "Pour les navigateurs (CORS) : * pour tous, ou https://exemple.fr, séparés par des virgules. Les appels de serveur à serveur ne sont pas concernés.",
  results: "Résultats",
  resultsHint:
    "Le contenu des réponses par défaut. Les requêtes peuvent demander d'autres valeurs dans ces limites.",
  defaultLimit: "Nombre de résultats par défaut",
  maxLimit: "Nombre de résultats maximum",
  maxLimitHint: "Les demandes au-delà sont plafonnées.",
  defaultLanguageHint: "Quand une requête n'a pas de lang (fr, en, de…).",
  reverseRadius: "Rayon du géocodage inverse",
  reverseRadiusHint:
    "Distance de recherche d'une adresse ou d'une rue, par défaut.",
  enabledLayers: "Couches",
  enabledLayersHint:
    "Les types de lieux inclus dans les réponses, sauf si une requête en demande d'autres.",
  ranking: "Classement",
  rankingHint:
    "L'ordre des résultats. Essayez un changement dans le bac à sable : il s'applique aussitôt.",
  wImportance: "Importance",
  wImportanceHint:
    "À quel point les lieux connus (capitales, monuments) passent en premier.",
  wPrefix: "Le nom commence par la saisie",
  wPrefixHint: "« br » → Bruxelles avant « Rue de Bruges ».",
  wNameMatch: "Mots dans le nom",
  wNameMatchHint:
    "Chaque mot tapé figure dans le nom lui-même, pas seulement dans l'adresse.",
  wNear: "Proximité",
  wNearHint: "Quand une requête donne lat et lon.",
  nearKm: "La proximité s'estompe sur",
  nearKmHint: "Au-delà de cette distance, être proche ne compte presque plus.",
  data: "Données",
  dataHint:
    "Valeurs par défaut des nouveaux imports, et mises à jour automatiques.",
  keepLanguagesHint:
    "Les noms et adresses dans ces langues sont gardés en plus du nom de chaque lieu (fr, en, de, nl…). Plus de langues, plus grosse base.",
  houseNumbersHint:
    "L'essentiel des données. Désactivé : rues, lieux et points d'intérêt seulement (environ un tiers de la taille).",
  updateEvery: "Mettre à jour les régions tous les",
  updateEveryHint:
    "Les fichiers sont actualisés chaque semaine. 0 : seulement sur clic de Mettre à jour.",
  dumpServer: "Serveur de téléchargement",
  dumpServerHint:
    "D'où viennent les fichiers Photon : le serveur de GraphHopper, ou un miroir avec les mêmes dossiers (continent/pays/photon-dump-…). Le catalogue est relu quand il change.",
  dumpVersion: "Version des fichiers",
  dumpVersionHint:
    "Le format des fichiers Photon (1.0). À changer seulement quand le catalogue passe à un nouveau format.",
  profile: "Profil",
  profileHint: "Votre compte sur ce serveur GeoPol.",
  preferences: "Préférences",
  preferencesHint: "L'apparence du tableau de bord, gardée sur cet appareil.",
  security: "Sécurité",
  securityHint:
    "Vous vous connectez avec {name}, qui gère aussi l'authentification à deux facteurs. Voici les appareils connectés à GeoPol.",
  shortcuts: "Raccourcis",
  users: "Utilisateurs",
  about: "À propos",
  username: "Nom d'utilisateur",
  usernameHint: "Le nom de votre compte, issu de l'authentification unique.",
  nameLabel: "Nom",
  displayName: "Nom",
  emailLabel: "E-mail",
  emailHint: "Sert à retrouver votre compte d'authentification unique.",
  deleteAccount: "Supprimer le compte",
  deleteAccountHint:
    "Supprime votre compte du tableau de bord. Les régions et les clés restent. C'est irréversible.",
  typeToConfirm: "Tapez {word} pour confirmer",
  appearance: "Apparence",
  themeSystem: "Système",
  themeLight: "Clair",
  themeDark: "Sombre",
  themeRosepine: "Rosé Pine",
  themeRosepineDawn: "Rosé Pine Dawn",
  manageThemes: "Créer et modifier des thèmes",
  manageThemesHint:
    "Vos propres thèmes se créent sur prefs.bayfield.dev et apparaissent dans toutes les applications.",
  languageLabel: "Langue",
  automatic: "Automatique",
  prefsTitle: "Partagé avec mes autres applications",
  prefsLabel: "Thème et langue",
  prefsHint:
    "Suivre ce que vous choisissez dans n'importe quelle application bayfield.dev, ici et sur vos autres appareils.",
  prefsConnected: "Synchronisé avec prefs.bayfield.dev en tant que {email}.",
  prefsApprove:
    "Validez dans le navigateur qui vient de s'ouvrir, puis revenez ici.",
  prefsOffline:
    "prefs.bayfield.dev est injoignable pour l'instant : les changements seront envoyés plus tard.",
  prefsConnect: "Connecter",
  prefsDisconnect: "Déconnecter",
  sessions: "Appareils connectés",
  thisDevice: "Cet appareil",
  lastActiveAt: "Actif {when}",
  signOutDevice: "Déconnecter",
  sessionsProtected:
    "Une session ouverte depuis moins de 72 heures ne peut pas déconnecter les plus anciennes. Utilisez l'un de vos appareils plus anciens, ou réessayez plus tard.",
  sessionDuration: "Rester connecté sur cet appareil",
  sessionDurationHint:
    "Durée sans activité avant de devoir se reconnecter, dans la limite de {days} jours après la connexion. Choisissez une durée courte sur un ordinateur partagé.",
  sessionDay: "{count} jour",
  sessionDays: "{count} jours",
  signOutOthers: "Déconnecter les autres appareils",
  usersHint:
    "Tous les comptes du tableau de bord. Les admins gèrent régions, clés et réglages ; les autres consultent.",
  adminsFromGroups:
    "Les admins sont les membres des groupes admin de {name}, mis à jour à chaque connexion.",
  you: "vous",
  role: "Rôle",
  role_user: "Lecteur",
  role_admin: "Admin",
  roleHint_user: "Voit le tableau de bord et utilise le bac à sable.",
  roleHint_admin:
    "Gère aussi les régions, les clés, les réglages et les utilisateurs.",
  pending: "Jamais connecté",
  pendingHint:
    "Associé à la première connexion avec cet e-mail ou ce nom d'utilisateur.",
  lastSeen: "Vu {when}",
  neverSeen: "Jamais connecté",
  signOutEverywhere: "Déconnecter partout",
  deleteUser: "Supprimer l'utilisateur",
  deleteUserConfirm: "Supprime le compte de {name}.",
  newUser: "Nouvel utilisateur",
  newUserHint:
    "La personne se connecte avec {name} : le compte est associé à la première connexion avec cet e-mail ou ce nom d'utilisateur.",
  userCreated: "Utilisateur créé",
  version: "Version {version}",
  updateShort: "Mise à jour disponible",
  aboutText:
    "Géocodage auto-hébergé : autocomplétion, recherche et géocodage inverse sur les données OpenStreetMap, avec PostGIS.",
  updates: "Mises à jour",
  updateCheckOff:
    "La vérification des mises à jour est désactivée sur ce serveur (UPDATE_CHECK).",
  checkingUpdates: "Recherche de mises à jour…",
  updateAvailable: "GeoPol {version} est disponible.",
  updateCheckFailed: "Impossible de vérifier les mises à jour.",
  upToDate: "Vous avez la dernière version.",
  noReleases: "Aucune version publiée pour l'instant.",
  updateHowTo: "Récupérez la dernière image et redémarrez pour mettre à jour.",
  lastChecked: "vérifié {when}",
  whatsNew: "Nouveautés",
  checkForUpdates: "Rechercher des mises à jour",
  allVersions: "Toutes les versions",
  releaseNotes: "Versions",
  mapData: "Données",
  mapDataText:
    "© contributeurs OpenStreetMap (ODbL), préparées par GraphHopper pour Photon. Fonds de carte © CARTO.",
  sourceCode: "Code source",
  scSearch: "Rechercher",
  scNewKey: "Nouvelle clé d'API",
  scSidebar: "Afficher/masquer la barre latérale",
  scPanel: "Afficher/masquer le panneau latéral",
  scClose: "Fermer / annuler",
  justNow: "à l'instant",
  minutesAgo: "il y a {n} min",
  hoursAgo: "il y a {n} h",
  daysAgo: "il y a {n} jours",
  customPlaces: "Lieux personnalisés",
  customPlacesHint:
    "Vos propres lieux (une salle, un bureau, un surnom pour un endroit) : tous les points d'accès les trouvent comme les lieux importés, et les mises à jour des régions n'y touchent pas.",
  newPlace: "Nouveau lieu",
  editPlace: "Modifier le lieu",
  deletePlace: "Supprimer ce lieu ?",
  deletePlaceHint: "« {name} » ne sera plus trouvé.",
  noPlaces: "Aucun lieu personnalisé",
  noPlacesHint:
    "Ajoutez un lieu absent d'OpenStreetMap, ou un nom que les gens donnent à un lieu qui y est.",
  filterPlaces: "Filtrer les lieux",
  category: "Catégorie",
  address: "Adresse",
  importance: "Importance",
  importanceHint:
    "Son rang face aux autres résultats (une ville vaut environ 0,6, un commerce environ 0,1).",
  updated: "Modifié",
  pickOnMap: "Cliquez sur la carte pour le placer",
  latitude: "Latitude",
  longitude: "Longitude",
  altNames: "Autres noms",
  altNamesPlaceholder: "QG, le bureau",
  altNamesHint:
    "Séparés par des virgules : chercher l'un d'eux trouve le lieu.",
  layer: "Couche",
  street: "Rue",
  housenumber: "Numéro",
  postcode: "Code postal",
  city: "Ville",
  countryCode: "Pays",
  note: "Note",
  notePlaceholder: "Affichée ici seulement",
  defaultFormat: "Format des réponses",
  defaultFormatHint:
    "Ce que renvoie /v1/… quand une requête ne précise rien (?format=). Les points d'accès Photon répondent toujours au format Photon.",
  format_geopol: "GeoPol",
  format_geojson: "GeoJSON",
  format_photon: "Photon (GeoJSON)",
  format_compact: "Compact",
  format_geopol_doc:
    "Par défaut : { results: [...] } avec le libellé, l'adresse détaillée, le point, l'emprise et l'identifiant OSM (voir plus haut).",
  format_geojson_doc:
    "Une FeatureCollection GeoJSON : un Point par résultat, les champs de GeoPol en propriétés, l'emprise en bbox.",
  format_photon_doc: "Le GeoJSON de Photon, exactement comme /api.",
  format_compact_doc:
    "Seulement l'identifiant, la couche, le libellé et le point (et la distance en inverse) : la réponse la plus légère, pour les listes d'autocomplétion.",
  synonyms: "Synonymes",
  synonymsHint:
    "Des mots équivalents dans une recherche : taper l'un trouve les lieux nommés avec n'importe lequel. S'applique tout de suite.",
  synonymGroups: "Groupes",
  synonymGroupsHint:
    "Un groupe par ligne, mots séparés par des virgules. Des mots simples uniquement ; accents et majuscules ignorés.",
  blocklist: "Liste de blocage",
  blocklistHint:
    "Des résultats qu'aucun point d'accès ne renvoie, quelle que soit la recherche : données fausses, doublons, lieux à ne pas montrer. S'applique tout de suite.",
  blockedIds: "Par identifiant",
  blockedIdsHint:
    "Identifiants OpenStreetMap tels que l'API les affiche (N pour un nœud, W un chemin, R une relation ; X un lieu personnalisé), un par ligne. Le bouton Masquer du bac à sable les ajoute ici.",
  blockedNames: "Par nom",
  blockedNamesHint:
    "Un motif par ligne, comparé au nom entier ; * remplace n'importe quoi (« *test* »). Accents et majuscules ignorés.",
  hideResult: "Masquer",
  hideResultHint:
    "Ajouter à la liste de blocage : plus aucun point d'accès ne le renvoie",
  resultHidden: "{id} ajouté à la liste de blocage",
  cache: "Cache",
  cacheHint:
    "Les requêtes identiques à quelques minutes d'intervalle reçoivent la réponse déjà calculée, depuis la mémoire. Contrôles d'accès, limites et comptage restent appliqués.",
  cacheEnabled: "Mettre les réponses en cache",
  cacheEnabledHint:
    "Les réponses portent un en-tête X-Cache (HIT ou MISS). Vidé à chaque changement des réglages, des lieux personnalisés, de la liste de blocage ou des régions.",
  cacheTtl: "Garder les réponses",
  cacheTtlHint: "Combien de temps une réponse est réutilisée.",
  cacheMax: "Réponses gardées",
  cacheMaxHint:
    "Au plus autant (les moins récemment utilisées partent d'abord). Quelques milliers occupent quelques mégaoctets.",
  cacheStats: "Utilisation",
  cacheEntries: "réponses en mémoire",
  cacheHitRate: "taux de réussite",
  cacheHits: "réussites",
  cacheMisses: "échecs",
  cacheSince: "Compteurs remis à zéro {when}",
  cacheClearHint: "Vide le cache et remet les compteurs à zéro.",
  cacheClear: "Vider le cache",
  cacheCleared: "Cache vidé",
  p_format:
    "Format de réponse : geopol (par défaut), geojson, photon ou compact. Voir Formats plus bas.",
  docsFormats: "Formats",
  docsFormatsText:
    "Les points d'accès /v1/ répondent au format GeoPol sauf si ?format= en demande un autre (le format par défaut du serveur se règle dans Réglages → Résultats).",
  docsCache: "Cache",
  docsCacheText:
    "Les requêtes identiques à quelques minutes d'intervalle sont servies depuis la mémoire : l'en-tête X-Cache indique HIT ou MISS. Chaque requête compte toujours dans les limites et quotas.",
  placeAccess: "Qui le trouve",
  placePublic: "Tout le monde (n'importe quelle clé, ou aucune)",
  placeKeysOnly: "Seulement certaines clés d'API",
  placeNoKeys: "Aucune clé d'API : créez-en une d'abord.",
  placeAccessHint:
    "Un lieu privé est absent des réponses aux requêtes faites sans l'une de ses clés, comme s'il n'existait pas. Le bac à sable le montre toujours.",
  privatePlaceHint: "Privé : seules certaines clés d'API le trouvent",
  oneKeyOnly: "1 clé",
  nKeysOnly: "{n} clés",
};

export type Lang = "en" | "fr";
export type Translate = (
  key: StringKey,
  vars?: Record<string, string | number>,
) => string;

export function resolveLang(setting: "auto" | Lang): Lang {
  if (setting !== "auto") return setting;
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function makeT(lang: Lang): Translate {
  const strings = lang === "fr" ? fr : en;
  return (key, vars) =>
    (strings[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
      String(vars?.[name] ?? `{${name}}`),
    );
}

export type Formats = ReturnType<typeof makeFormats>;

export function makeFormats(lang: Lang) {
  const locale =
    lang === "fr"
      ? "fr-FR"
      : navigator.language.toLowerCase().startsWith("en")
        ? navigator.language
        : "en-GB";
  const mediumDate = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const number = new Intl.NumberFormat(locale);
  const compact = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const oneDecimal = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  });
  // Usage periods are UTC dates (as the server counts them), shown as such.
  const dayMonth = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const monthYear = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const shortMonth = new Intl.DateTimeFormat(locale, {
    month: "short",
    timeZone: "UTC",
  });
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const signedPercent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 0,
    signDisplay: "exceptZero",
  });
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  const units =
    lang === "fr"
      ? ["o", "Ko", "Mo", "Go", "To"]
      : ["B", "KB", "MB", "GB", "TB"];

  return {
    locale,
    number: (n: number) => number.format(n),
    /** "1.2M", "4.1 k". */
    compact: (n: number) => compact.format(n),
    mediumDate: (t: string | Date) => mediumDate.format(new Date(t)),
    /** A UTC day: "23 Nov". */
    dayMonth: (day: string) => dayMonth.format(new Date(day)),
    /** A UTC day with its weekday: "Mon, 23 Nov 2026". */
    weekday: (day: string) => weekday.format(new Date(day)),
    /** A UTC month: "November 2026". */
    monthYear: (day: string) => monthYear.format(new Date(day)),
    /** A UTC month: "Nov". */
    shortMonth: (day: string) => shortMonth.format(new Date(day)),
    /** "4.2%". */
    percent: (ratio: number) => percent.format(ratio),
    /** "+12%", "−3%", "0%". */
    signedPercent: (ratio: number) => signedPercent.format(ratio),
    /** A clock time: "14:05:12". */
    time: (t: Date) => time.format(t),
    /** "12 KB", "3.4 GB". */
    bytes(n: number): string {
      let i = 0;
      while (n >= 1024 && i < units.length - 1) {
        n /= 1024;
        i++;
      }
      return `${i === 0 ? number.format(n) : oneDecimal.format(n)} ${units[i]}`;
    },
    /** "4.2 ms", "120 ms", "1.3 s". */
    ms: (n: number) =>
      n < 10
        ? `${oneDecimal.format(n)} ms`
        : n < 1000
          ? `${Math.round(n)} ms`
          : `${oneDecimal.format(n / 1000)} s`,
    /** "45 s", "8 min", "2 h 10". */
    duration(seconds: number): string {
      if (seconds < 60) return `${Math.round(seconds)} s`;
      if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
      const h = Math.floor(seconds / 3600);
      return `${h} h ${String(Math.round((seconds % 3600) / 60)).padStart(2, "0")}`;
    },
    /** "5 min ago", "3 days ago". */
    relative(t: string | Date, tr: Translate): string {
      const diff = (Date.now() - new Date(t).getTime()) / 1000;
      if (diff < 60) return tr("justNow");
      if (diff < 3600) return tr("minutesAgo", { n: Math.floor(diff / 60) });
      if (diff < 86400) return tr("hoursAgo", { n: Math.floor(diff / 3600) });
      if (diff < 30 * 86400)
        return tr("daysAgo", { n: Math.floor(diff / 86400) });
      return mediumDate.format(new Date(t));
    },
  };
}
