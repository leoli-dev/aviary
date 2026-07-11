import { html, useEffect, useRef, useState } from "../h.js";

// Waveform player (wavesurfer v7) with a native <audio> as the fallback
// and the download anchor beside it.
export function Player({ src, downloadName }) {
  const boxRef = useRef(null);
  const wsRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState("0.0");

  useEffect(() => {
    let dead = false;
    setFailed(false); setPlaying(false);
    import("wavesurfer").then(({ default: WaveSurfer }) => {
      if (dead || !boxRef.current) return;
      const styles = getComputedStyle(document.documentElement);
      const ws = WaveSurfer.create({
        container: boxRef.current,
        url: src,
        height: 64,
        waveColor: styles.getPropertyValue("--text-dim").trim() || "#8b93a1",
        progressColor: styles.getPropertyValue("--accent").trim() || "#e8a13d",
        cursorColor: styles.getPropertyValue("--accent").trim() || "#e8a13d",
        barWidth: 2, barGap: 1, barRadius: 1,
      });
      ws.on("play", () => setPlaying(true));
      ws.on("pause", () => setPlaying(false));
      ws.on("finish", () => setPlaying(false));
      ws.on("timeupdate", (t) => setTime(t.toFixed(1)));
      ws.on("error", () => setFailed(true));
      wsRef.current = ws;
    }).catch(() => setFailed(true));
    return () => { dead = true; wsRef.current?.destroy(); wsRef.current = null; };
  }, [src]);

  if (failed) {
    return html`<div>
      <audio controls src=${src} style="width:100%"></audio>
    </div>`;
  }
  return html`<div>
    <div class="wave" ref=${boxRef}></div>
    <div class="ecard-actions" style="padding:10px 0 0">
      <button class="btn primary" onClick=${() => wsRef.current?.playPause()}>
        ${playing ? "暂停" : "播放"}
      </button>
      <span class="mono muted">${time}s</span>
      <span style="flex:1"></span>
      <a class="btn" href="${src}${src.includes("?") ? "&" : "?"}download=true"
         download=${downloadName || ""}>下载</a>
    </div>
  </div>`;
}
