import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const STATIC = join(dirname(fileURLToPath(import.meta.url)), "..", "tts_hub", "static");
const LANGS = ["en", "fr", "zh"];

const dict = (lang) =>
  JSON.parse(readFileSync(join(STATIC, "locales", `${lang}.json`), "utf8"));

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? jsFiles(join(dir, entry.name))
      : entry.name.endsWith(".js") ? [join(dir, entry.name)] : []);
}

test("every locale defines exactly the same keys", () => {
  const [en, ...others] = LANGS.map(dict);
  const expected = Object.keys(en).sort();
  for (const [index, other] of others.entries()) {
    assert.deepEqual(Object.keys(other).sort(), expected,
      `${LANGS[index + 1]}.json drifted from en.json`);
  }
});

test("no locale leaves a string untranslated by accident", () => {
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(dict(lang))) {
      assert.equal(typeof value, "string", `${lang}:${key} is not a string`);
      assert.notEqual(value.trim(), "", `${lang}:${key} is empty`);
    }
  }
});

test("every t(\"key\") used by the WebUI exists in the dictionaries", () => {
  const en = dict("en");
  const missing = new Set();
  for (const file of jsFiles(join(STATIC, "js"))) {
    const source = readFileSync(file, "utf8");
    for (const [, key] of source.matchAll(/\bt\(\s*"([\w.]+)"/g)) {
      if (!(key in en)) missing.add(`${file.split("/static/")[1]}: ${key}`);
    }
  }
  assert.deepEqual([...missing], []);
});
