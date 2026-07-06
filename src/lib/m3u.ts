export type Channel = {
  name: string;
  logo?: string;
  group?: string;
  tvgId?: string;
  country?: string;   // ISO code or free-form (e.g. "us", "bd")
  language?: string;  // e.g. "eng", "ben"
  category?: string;  // e.g. "news", "sports"
  sources: { repo: string; file: string }[]; // provenance
  urls: string[];     // failover URLs
};

function attr(line: string, key: string): string | undefined {
  const re = new RegExp(`${key}="([^"]*)"`, "i");
  const m = line.match(re);
  return m && m[1] ? m[1] : undefined;
}

/** Derive country/category hints from a playlist file path (iptv-org convention). */
export function hintsFromPath(path: string): { country?: string; category?: string } {
  const p = path.toLowerCase();
  const streams = p.match(/streams\/([a-z0-9_-]+)\.m3u8?$/i);
  if (streams) {
    const token = streams[1];
    // e.g. "us", "bd", or "us_sports"
    const [country, rest] = token.split("_");
    return { country, category: rest };
  }
  const categories = p.match(/categor(?:y|ies)\/([a-z0-9_-]+)\.m3u8?$/i);
  if (categories) return { category: categories[1] };
  const languages = p.match(/languages\/([a-z0-9_-]+)\.m3u8?$/i);
  if (languages) return { category: undefined, country: undefined }; // language handled elsewhere
  const countries = p.match(/countries\/([a-z0-9_-]+)\.m3u8?$/i);
  if (countries) return { country: countries[1] };
  return {};
}

export function parseM3U(
  text: string,
  provenance: { repo: string; file: string }
): Channel[] {
  const channels: Channel[] = [];
  const lines = text.split(/\r?\n/);
  const pathHints = hintsFromPath(provenance.file);
  let cur: Partial<Channel> | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      const commaIdx = line.indexOf(",");
      const name = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : "Unknown";
      cur = {
        name,
        logo: attr(line, "tvg-logo"),
        group: attr(line, "group-title"),
        tvgId: attr(line, "tvg-id"),
        country: attr(line, "tvg-country") || pathHints.country,
        language: attr(line, "tvg-language"),
        category: pathHints.category,
        sources: [provenance],
        urls: [],
      };
    } else if (line.startsWith("#")) {
      continue;
    } else if (cur) {
      cur.urls = [line];
      channels.push(cur as Channel);
      cur = null;
    }
  }
  return channels;
}

function mergeCsv(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  const set = new Set(
    [...a.split(/[;,]/), ...b.split(/[;,]/)]
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return Array.from(set).join(";");
}

export function mergeChannels(lists: Channel[][]): Channel[] {
  const map = new Map<string, Channel>();
  for (const list of lists) {
    for (const ch of list) {
      // Key by tvg-id when present (stable across playlists); otherwise fall back to
      // name + country so identical channel names in different countries don't collapse.
      const key = (
        ch.tvgId
          ? `id:${ch.tvgId}`
          : `nm:${ch.name.toLowerCase().trim()}|c:${(ch.country || "").toLowerCase()}`
      );
      const existing = map.get(key);
      if (existing) {
        for (const u of ch.urls) if (!existing.urls.includes(u)) existing.urls.push(u);
        for (const s of ch.sources) {
          if (!existing.sources.some((x) => x.repo === s.repo && x.file === s.file)) {
            existing.sources.push(s);
          }
        }
        if (!existing.logo && ch.logo) existing.logo = ch.logo;
        if (!existing.group && ch.group) existing.group = ch.group;
        if (!existing.country && ch.country) existing.country = ch.country;
        existing.language = mergeCsv(existing.language, ch.language);
        existing.category = mergeCsv(existing.category, ch.category);
      } else {
        map.set(key, {
          ...ch,
          urls: [...ch.urls],
          sources: [...ch.sources],
        });
      }
    }
  }
  return Array.from(map.values());
}

/** Parse a GitHub repo input into { owner, repo }. Accepts full URLs or owner/repo. */
export function parseRepoRef(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/$/, "");
  if (!s) return null;
  const urlMatch = s.match(/github\.com[/:]([^/]+)\/([^/]+)/i);
  if (urlMatch) return { owner: urlMatch[1], repo: urlMatch[2] };
  const shortMatch = s.match(/^([^/\s]+)\/([^/\s]+)$/);
  if (shortMatch) return { owner: shortMatch[1], repo: shortMatch[2] };
  return null;
}
