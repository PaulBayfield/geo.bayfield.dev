// GeoPol's formats, added to the shared ones (@paulbayfield/ui): UTC days and months of the usage
// periods, signed percentages, clock times with seconds, response times and durations.

import type { Formats, Lang } from "@paulbayfield/ui";

export function geoFormats(lang: Lang, shared: Formats) {
  const { locale } = shared;
  void lang;
  const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  // Usage periods are UTC dates (as the server counts them), shown as such.
  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const monthYear = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const shortMonth = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const signedPercent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", second: "2-digit" });

  return {
    /** A UTC day: "23 Nov". */
    dayMonth: (day: string) => dayMonth.format(new Date(day)),
    /** A UTC day with its weekday: "Mon, 23 Nov 2026". */
    weekday: (day: string) => weekday.format(new Date(day)),
    /** A UTC month: "November 2026". */
    monthYear: (day: string) => monthYear.format(new Date(day)),
    /** A UTC month: "Nov". */
    shortMonth: (day: string) => shortMonth.format(new Date(day)),
    /** "+12%", "−3%", "0%". */
    signedPercent: (ratio: number) => signedPercent.format(ratio),
    /** A clock time with seconds: "14:05:12". */
    time: (t: string | Date | number) => time.format(new Date(t)),
    /** "4.2 ms", "120 ms", "1.3 s". */
    ms: (n: number) => (n < 10 ? `${oneDecimal.format(n)} ms` : n < 1000 ? `${Math.round(n)} ms` : `${oneDecimal.format(n / 1000)} s`),
    /** "45 s", "8 min", "2 h 10". */
    duration(seconds: number): string {
      if (seconds < 60) return `${Math.round(seconds)} s`;
      if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
      const h = Math.floor(seconds / 3600);
      return `${h} h ${String(Math.round((seconds % 3600) / 60)).padStart(2, "0")}`;
    },
  };
}
