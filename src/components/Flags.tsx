// Country flags (flag-icons), a few in a row with "+4" for the rest.

import { flagUrl } from "../lib/flags";

/** A country's flag (or several, overlapping, for a group of countries). Nothing when unknown. */
export function Flags({ codes, max = 3, size = 14, count = true }: { codes: (string | null | undefined)[]; max?: number; size?: number; /** "+4" after the flags shown. */ count?: boolean }) {
  const urls = [...new Set(codes.filter(Boolean).map((c) => c!.toLowerCase()))]
    .map((c) => [c, flagUrl(c)] as const)
    .filter((x): x is readonly [string, string] => !!x[1]);
  if (!urls.length) return null;
  const shown = urls.slice(0, max);
  return (
    <span className="flags" style={{ height: size }} title={urls.map(([c]) => c.toUpperCase()).join(", ")}>
      {shown.map(([c, url]) => (
        <img key={c} className="flag" src={url} alt="" width={Math.round((size * 4) / 3)} height={size} loading="lazy" />
      ))}
      {count && urls.length > max && <span className="flags-more">+{urls.length - max}</span>}
    </span>
  );
}
