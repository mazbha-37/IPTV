import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Player } from "@/components/Player";
import type { Channel } from "@/lib/m3u";
import { Loader2, Tv, Github, Search } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Index,
});

const STORAGE_KEY = "repotv:repos";

type SourcesResponse = {
  channels: Channel[];
  repos: { repo: string; playlistFiles: string[]; channelCount: number; error?: string }[];
};

function Index() {
  const [reposText, setReposText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SourcesResponse | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<string>("");
  const [country, setCountry] = useState<string>("");
  const [language, setLanguage] = useState<string>("");
  const [category, setCategory] = useState<string>("");

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved) setReposText(saved);
  }, []);

  async function load() {
    const repos = reposText
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (repos.length === 0) {
      setError("Paste at least one GitHub repo URL.");
      return;
    }
    setLoading(true);
    setError(null);
    setSelectedIdx(null);
    setGroup("");
    setCountry("");
    setLanguage("");
    setCategory("");
    try {
      localStorage.setItem(STORAGE_KEY, reposText);
      const res = await fetch("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repos }),
      });
      const json = (await res.json()) as SourcesResponse | { error: string };
      if (!res.ok || "error" in json) {
        setError(("error" in json && json.error) || `Failed (${res.status})`);
        setData(null);
      } else {
        setData(json);
        if (json.channels.length > 0) setSelectedIdx(0);
      }
    } catch (e: any) {
      setError(e?.message ?? "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  const channels = data?.channels ?? [];

  function uniqValues(pick: (c: Channel) => string | undefined) {
    const s = new Set<string>();
    for (const c of channels) {
      const v = pick(c);
      if (!v) continue;
      // handle csv-merged values like "eng;ben"
      for (const part of v.split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
        s.add(part);
      }
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }
  const groups = useMemo(() => uniqValues((c) => c.group), [channels]);
  const countries = useMemo(() => uniqValues((c) => c.country), [channels]);
  const languages = useMemo(() => uniqValues((c) => c.language), [channels]);
  const categories = useMemo(() => uniqValues((c) => c.category), [channels]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const has = (val: string | undefined, want: string) =>
      !want ||
      (val
        ? val
            .split(/[;,]/)
            .map((s) => s.trim().toLowerCase())
            .includes(want.toLowerCase())
        : false);
    return channels
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => {
        if (group && c.group !== group) return false;
        if (!has(c.country, country)) return false;
        if (!has(c.language, language)) return false;
        if (!has(c.category, category)) return false;
        if (q && !c.name.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [channels, search, group, country, language, category]);

  const selected = selectedIdx !== null ? channels[selectedIdx] : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4">
          <Tv className="h-6 w-6 text-primary" />
          <h1 className="text-lg font-semibold">RepoTV</h1>
          <span className="hidden text-sm text-muted-foreground sm:inline">
            IPTV player powered by GitHub playlists
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        <section className="mb-6 rounded-lg border border-border bg-card p-4">
          <label className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Github className="h-4 w-4" />
            GitHub repos or direct M3U/M3U8 playlist URLs
          </label>
          <Textarea
            value={reposText}
            onChange={(e) => setReposText(e.target.value)}
            placeholder={`Paste one per line. Examples:
https://github.com/Mrgify/Mrgify-BDIX-IPTV
iptv-org/iptv
https://go.skym3u.top/rprk.m3u`}
            rows={4}
            className="font-mono text-xs"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={load} disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Scanning…
                </>
              ) : (
                "Load channels"
              )}
            </Button>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          {data && (
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              {data.repos.map((r) => (
                <div key={r.repo}>
                  <span className="font-medium text-foreground">{r.repo}</span> —{" "}
                  {r.error ? (
                    <span className="text-destructive">{r.error}</span>
                  ) : (
                    <>
                      {r.playlistFiles.length} playlist file
                      {r.playlistFiles.length === 1 ? "" : "s"}, {r.channelCount} channels
                    </>
                  )}
                </div>
              ))}
              <div className="pt-1 font-medium text-foreground">
                Total unique channels: {channels.length}
              </div>
            </div>
          )}
        </section>

        {channels.length > 0 && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
            <div>
              {selected ? (
                <Player key={selected.name} urls={selected.urls} channelName={selected.name} />
              ) : (
                <div className="flex aspect-video items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Select a channel to start watching
                </div>
              )}
            </div>

            <aside className="rounded-lg border border-border bg-card">
              <div className="space-y-2 border-b border-border p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search channels…"
                    className="pl-8"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {countries.length > 0 && (
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                    >
                      <option value="">All countries</option>
                      {countries.map((v) => (
                        <option key={v} value={v}>{v.toUpperCase()}</option>
                      ))}
                    </select>
                  )}
                  {languages.length > 0 && (
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                    >
                      <option value="">All languages</option>
                      {languages.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  )}
                  {categories.length > 0 && (
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                    >
                      <option value="">All categories</option>
                      {categories.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  )}
                  {groups.length > 0 && (
                    <select
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                      className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                    >
                      <option value="">All groups</option>
                      {groups.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  Showing {filtered.length} of {channels.length} channels
                </div>

              </div>
              <ul className="max-h-[70vh] overflow-y-auto">
                {filtered.map(({ c, i }) => (
                  <li key={`${c.name}-${i}`}>
                    <button
                      onClick={() => setSelectedIdx(i)}
                      className={`flex w-full items-center gap-3 border-b border-border/60 px-3 py-2 text-left transition-colors hover:bg-accent ${
                        selectedIdx === i ? "bg-accent" : ""
                      }`}
                    >
                      {c.logo ? (
                        <img
                          src={c.logo}
                          alt=""
                          loading="lazy"
                          className="h-8 w-8 shrink-0 rounded object-contain bg-muted"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
                          }}
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-muted text-xs">
                          <Tv className="h-4 w-4 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{c.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[
                            c.country ? c.country.toUpperCase() : null,
                            c.language,
                            c.category,
                            c.group,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          {c.urls.length > 1 ? ` · ${c.urls.length} sources` : ""}
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && (
                  <li className="p-4 text-center text-sm text-muted-foreground">
                    No channels match your filters.
                  </li>
                )}
              </ul>
            </aside>
          </section>
        )}

        {!loading && channels.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            Paste GitHub repo URLs above and click "Load channels" to start.
          </div>
        )}
      </main>
    </div>
  );
}
