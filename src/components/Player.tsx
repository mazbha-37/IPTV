import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

type Props = {
  urls: string[];
  channelName: string;
};

function proxied(url: string) {
  return `/api/proxy?url=${encodeURIComponent(url)}`;
}

export function Player({ urls, channelName }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [status, setStatus] = useState<string>("");
  const [attemptIdx, setAttemptIdx] = useState(0);
  const [useProxy, setUseProxy] = useState(false);

  useEffect(() => {
    // Reset when channel changes
    setAttemptIdx(0);
    setUseProxy(false);
  }, [urls]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || urls.length === 0) return;

    if (attemptIdx >= urls.length) {
      setStatus("All stream sources failed.");
      return;
    }

    const rawUrl = urls[attemptIdx];
    const src = useProxy ? proxied(rawUrl) : rawUrl;
    setStatus(
      `Loading source ${attemptIdx + 1}/${urls.length}${useProxy ? " (via proxy)" : ""}…`
    );

    // Cleanup previous
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const advance = (reason: string) => {
      console.warn(`[Player] ${reason} — url:`, src);
      if (!useProxy) {
        setUseProxy(true);
      } else {
        setUseProxy(false);
        setAttemptIdx((i) => i + 1);
      }
    };

    const isHls = /\.m3u8($|\?)/i.test(rawUrl);

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStatus("");
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          advance(`HLS fatal: ${data.type}/${data.details}`);
        }
      });
    } else {
      // Native (Safari) or direct video
      video.src = src;
      const onLoaded = () => {
        setStatus("");
        video.play().catch(() => {});
      };
      const onError = () => advance("native video error");
      video.addEventListener("loadedmetadata", onLoaded);
      video.addEventListener("error", onError);
      return () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.removeEventListener("error", onError);
      };
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [urls, attemptIdx, useProxy]);

  return (
    <div className="w-full">
      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
        <video
          ref={videoRef}
          controls
          playsInline
          className="h-full w-full"
        />
        {status && (
          <div className="pointer-events-none absolute inset-x-0 top-0 bg-black/60 px-3 py-2 text-xs text-white">
            {status}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <div className="min-w-0 flex-1 truncate font-medium text-foreground">{channelName}</div>
        <div className="flex flex-wrap items-center gap-2">
          {urls.length > 1 && (
            <select
              value={attemptIdx}
              onChange={(e) => {
                setUseProxy(false);
                setAttemptIdx(Number(e.target.value));
              }}
              className="max-w-[220px] truncate rounded-md border border-input bg-background px-2 py-1 text-xs"
              title="Choose stream source"
            >
              {urls.map((u, i) => {
                let host = u;
                try { host = new URL(u).hostname; } catch { /* keep raw */ }
                return (
                  <option key={u + i} value={i}>
                    Source {i + 1} — {host}
                  </option>
                );
              })}
            </select>
          )}
          <button
            onClick={() => setUseProxy((p) => !p)}
            className={`rounded-md border border-input px-2 py-1 text-xs transition-colors ${
              useProxy ? "bg-primary text-primary-foreground" : "bg-background hover:bg-accent"
            }`}
            title="Route through server proxy (helps with CORS / geo blocks)"
          >
            Proxy: {useProxy ? "on" : "off"}
          </button>
          <span className="shrink-0 text-xs">{attemptIdx + 1}/{urls.length}</span>
        </div>
      </div>
    </div>
  );
}
