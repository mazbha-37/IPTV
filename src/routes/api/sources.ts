import { createFileRoute } from "@tanstack/react-router";
import { parseM3U, mergeChannels, parseRepoRef, type Channel } from "@/lib/m3u";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function ghJson(url: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "RepoTV",
    },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${url}`);
  return res.json();
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "RepoTV" } });
  if (!res.ok) throw new Error(`Fetch ${res.status}: ${url}`);
  return res.text();
}

type RepoResult = {
  repo: string;
  playlistFiles: string[];
  channelCount: number;
  error?: string;
};

async function scanRepo(input: string): Promise<{ channels: Channel[]; info: RepoResult }> {
  const trimmed = input.trim();
  const info: RepoResult = { repo: trimmed, playlistFiles: [], channelCount: 0 };

  // Direct playlist URL support (.m3u / .m3u8, optionally with query string)
  const isPlaylistUrl =
    /^https?:\/\//i.test(trimmed) && /\.m3u8?(\?|$)/i.test(trimmed);
  if (isPlaylistUrl) {
    try {
      const txt = await fetchText(trimmed);
      if (!/#EXTINF/i.test(txt)) {
        info.error = "URL did not return a valid M3U playlist";
        return { channels: [], info };
      }
      let host = trimmed;
      try { host = new URL(trimmed).hostname; } catch { /* keep raw */ }
      const channels = parseM3U(txt, { repo: host, file: trimmed });
      info.playlistFiles = [trimmed];
      info.channelCount = channels.length;
      return { channels, info };
    } catch (e: any) {
      info.error = e?.message ?? String(e);
      return { channels: [], info };
    }
  }

  const ref = parseRepoRef(input);
  if (!ref) {
    info.error = "Invalid GitHub URL or playlist URL";
    return { channels: [], info };
  }

  try {
    const meta = await ghJson(`https://api.github.com/repos/${ref.owner}/${ref.repo}`);
    const branch: string = meta.default_branch || "main";
    const tree = await ghJson(
      `https://api.github.com/repos/${ref.owner}/${ref.repo}/git/trees/${branch}?recursive=1`
    );
    let files: string[] = (tree.tree || [])
      .filter((n: any) => n.type === "blob" && /\.m3u8?$/i.test(n.path))
      .map((n: any) => n.path);

    // Cap huge repos (e.g. iptv-org has hundreds of playlists across
    // streams/countries/categories which are supersets of each other).
    // Prefer country-scoped streams (they include country hints in the path)
    // and skip clearly redundant category/language mirrors.
    const MAX_FILES = 400;
    if (files.length > MAX_FILES) {
      const streams = files.filter((f) => /(^|\/)streams\//i.test(f));
      files = (streams.length > 0 ? streams : files).slice(0, MAX_FILES);
    }
    info.playlistFiles = files;

    const lists: Channel[][] = [];
    const CONCURRENCY = 8;
    let cursor = 0;
    async function worker() {
      while (cursor < files.length) {
        const idx = cursor++;
        const path = files[idx];
        const raw = `https://raw.githubusercontent.com/${ref!.owner}/${ref!.repo}/${branch}/${path}`;
        try {
          const txt = await fetchText(raw);
          if (!/#EXTINF/i.test(txt)) continue;
          lists.push(parseM3U(txt, { repo: `${ref!.owner}/${ref!.repo}`, file: path }));
        } catch {
          // ignore individual playlist errors
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    const channels = mergeChannels(lists);
    info.channelCount = channels.length;
    return { channels, info };
  } catch (e: any) {
    info.error = e?.message ?? String(e);
    return { channels: [], info };
  }
}

export const Route = createFileRoute("/api/sources")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as { repos?: string[] };
          const repos = Array.isArray(body.repos) ? body.repos.filter(Boolean) : [];
          if (repos.length === 0) {
            return new Response(JSON.stringify({ error: "No repos provided" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS },
            });
          }
          const results = await Promise.all(repos.map((r) => scanRepo(r)));
          const channels = mergeChannels(results.map((r) => r.channels));
          return new Response(
            JSON.stringify({
              channels,
              repos: results.map((r) => r.info),
            }),
            { status: 200, headers: { "Content-Type": "application/json", ...CORS } }
          );
        } catch (e: any) {
          return new Response(JSON.stringify({ error: e?.message ?? "Unknown error" }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS },
          });
        }
      },
    },
  },
});
