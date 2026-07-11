// Build-free i18n: a locale signal plus a flat-key t() with {var} interpolation.
// Dictionaries are vendored JSON under /locales/; en is always loaded as the
// fallback. Components subscribe to language changes simply by calling t()
// during render (it reads the locale signal).
import { signal, effect } from "./h.js";

const LANGS = ["en", "fr", "zh"];
const stored = localStorage.getItem("aviary-locale");
export const locale = signal(LANGS.includes(stored) ? stored : "auto");

export function resolveLang(pref = locale.value) {
  if (LANGS.includes(pref)) return pref;
  const n = (navigator.language || "en").toLowerCase();
  if (n.startsWith("fr")) return "fr";
  if (n.startsWith("zh")) return "zh";
  return "en";
}

const dicts = {};
async function load(lang) {
  if (!dicts[lang]) dicts[lang] = await fetch(`/locales/${lang}.json`).then(r => r.json());
}

export async function setLocale(pref) {
  const lang = resolveLang(pref);
  await load(lang);
  if (pref === "auto") localStorage.removeItem("aviary-locale");
  else localStorage.setItem("aviary-locale", pref);
  locale.value = pref;
}

export function t(key, vars) {
  let s = (dicts[resolveLang()] || {})[key] ?? (dicts.en || {})[key];
  if (s === undefined) { console.warn(`i18n: missing key "${key}"`); return key; }
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`) : s;
}

// Engine-reported labels (capabilities params/voices): either a plain string
// (third-party engines — shown verbatim) or an {en, fr, zh} dict.
export function tLabel(label) {
  if (label == null || typeof label === "string") return label;
  return label[resolveLang()] ?? label.en ?? Object.values(label)[0];
}

// Known backend error / upload-warning patterns get key-based translation;
// anything unrecognized is shown as-is (no machine translation of arbitrary
// backend strings).
const PATTERNS = [
  [/^(.+?) cloning requires the reference transcript/, m => t("err.needTranscript", { engine: m[1] })],
  [/^(.+?) requires a reference audio/, m => t("err.needRef", { engine: m[1] })],
  [/^Quite short \(([\d.]+) s\)/, m => t("warn.short", { n: m[1] })],
  [/^Quite long \((\d+) s\)/, m => t("warn.long", { n: m[1] })],
  [/^Low sample rate \((\d+) Hz\)/, m => t("warn.lowSr", { n: m[1] })],
  [/^Clipping detected/, () => t("warn.clipping")],
  [/^Very low volume/, () => t("warn.quiet")],
];
export function tBackend(msg) {
  if (!msg) return msg;
  for (const [re, fn] of PATTERNS) {
    const m = String(msg).match(re);
    if (m) return fn(m);
  }
  return msg;
}

effect(() => { document.documentElement.lang = resolveLang(); });

await load("en");
const initial = resolveLang();
if (initial !== "en") await load(initial);
