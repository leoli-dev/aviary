// One shared <audio> element for the whole app (results, voices, history).
// Signals expose which key is playing and its position for progress bars.
import { signal } from "./h.js";

export const playing = signal(null);   // key of the playing item, or null
export const pos = signal(0);
export const dur = signal(0);

const audio = new Audio();
audio.preload = "auto";
audio.addEventListener("timeupdate", () => { pos.value = audio.currentTime; });
audio.addEventListener("durationchange", () => {
  if (isFinite(audio.duration)) dur.value = audio.duration;
});
audio.addEventListener("ended", () => { playing.value = null; pos.value = 0; });
audio.addEventListener("error", () => { playing.value = null; });

export function toggle(key, url) {
  if (playing.value === key) { stop(); return; }
  audio.src = url;
  pos.value = 0; dur.value = 0;
  playing.value = key;
  audio.play().catch(() => { playing.value = null; });
}

export function stop() {
  audio.pause();
  audio.removeAttribute("src");
  playing.value = null;
  pos.value = 0;
}

export function seekTo(frac) {
  if (isFinite(audio.duration)) audio.currentTime = frac * audio.duration;
}

export const fmtTime = (s) => {
  if (!isFinite(s)) return "0:00";
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
};
