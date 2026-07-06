import { createFileRoute } from "@tanstack/react-router";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "Content-Length, Content-Type",
};

function isPlaylist(url: string, contentType: string | null): boolean {
  if (/\.m3u8?($|\?)/i.test(url)) return true;
  if (!contentType) return false;
  const ct = contentType.toLowerCase();
  return ct.includes("mpegurl") || ct.includes("m3u");
}

function rewritePlaylist(text: string, baseUrl: string, selfOrigin: string): string {
  const base = new URL(baseUrl);
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw;
    const trimmed = line.trim();
    if (!trimmed) {
      out.push(line);
      continue;
    }
    if (trimmed.startsWith("#")) {
      // Rewrite URI="..." inside tags (EXT-X-KEY, EXT-X-MAP, EXT-X-MEDIA)
      const rewritten = line.replace(/URI="([^"]+)"/g, (_m, u) => {
        const abs = new URL(u, base).toString();
        return `URI="${selfOrigin}/api/proxy?url=${encodeURIComponent(abs)}"`;
      });
      out.push(rewritten);
      continue;
    }
    // Media/segment URL line
    try {
      const abs = new URL(trimmed, base).toString();
      out.push(`${selfOrigin}/api/proxy?url=${encodeURIComponent(abs)}`);
    } catch {
      out.push(line);
    }
  }
  return out.join("\n");
}

export const Route = createFileRoute("/api/proxy")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        const reqUrl = new URL(request.url);
        const target = reqUrl.searchParams.get("url");
        if (!target) {
          return new Response("Missing url", { status: 400, headers: CORS });
        }
        let targetUrl: URL;
        try {
          targetUrl = new URL(target);
        } catch {
          return new Response("Invalid url", { status: 400, headers: CORS });
        }
        if (!/^https?:$/.test(targetUrl.protocol)) {
          return new Response("Unsupported protocol", { status: 400, headers: CORS });
        }
        try {
          const upstream = await fetch(targetUrl.toString(), {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 RepoTV/1.0",
              Accept: "*/*",
              Referer: `${targetUrl.protocol}//${targetUrl.host}/`,
            },
            redirect: "follow",
          });

          const contentType = upstream.headers.get("content-type");
          const selfOrigin = `${reqUrl.protocol}//${reqUrl.host}`;

          // Normalize upstream failures: never propagate 5xx from our own
          // origin (Lovable's runtime reporter treats those as app crashes
          // and shows a blank screen). Return 404 so hls.js still fires a
          // fatal error and our client-side failover advances to the next
          // source, without tripping the error boundary.
          const outStatus = upstream.ok
            ? upstream.status
            : upstream.status >= 500
              ? 404
              : upstream.status;

          if (isPlaylist(targetUrl.toString(), contentType)) {
            if (!upstream.ok) {
              return new Response("Upstream unavailable", {
                status: outStatus,
                headers: { "Content-Type": "text/plain", ...CORS },
              });
            }
            const text = await upstream.text();
            const rewritten = rewritePlaylist(text, targetUrl.toString(), selfOrigin);
            return new Response(rewritten, {
              status: 200,
              headers: {
                "Content-Type": "application/vnd.apple.mpegurl",
                "Cache-Control": "no-store",
                ...CORS,
              },
            });
          }

          // Stream binary segments through
          const headers = new Headers();
          const passthrough = ["content-type", "content-length", "accept-ranges", "content-range"];
          for (const h of passthrough) {
            const v = upstream.headers.get(h);
            if (v) headers.set(h, v);
          }
          for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
          return new Response(upstream.body, { status: outStatus, headers });
        } catch (e: any) {
          // Network error reaching upstream — same rationale as above.
          console.warn("[api/proxy] upstream fetch failed:", e?.message);
          return new Response("Upstream unreachable", {
            status: 404,
            headers: { "Content-Type": "text/plain", ...CORS },
          });
        }
      },
    },
  },
});
