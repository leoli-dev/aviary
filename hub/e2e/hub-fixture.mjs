// Boots a real hub against a throwaway TTS_HUB_ROOT so browser tests exercise
// the actual FastAPI app, SSE stream and static WebUI — not a mock.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HUB_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(HUB_DIR, "..");

/** A hub root containing only the engines a test actually needs. */
export function makeRoot({ hub = {}, engines = ["fake"] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "aviary-e2e-"));
  mkdirSync(join(root, "engines"));
  for (const id of engines) {
    symlinkSync(join(REPO, "engines", id), join(root, "engines", id));
  }
  const lines = ["[hub]", 'host = "127.0.0.1"', 'data_dir = "data"'];
  for (const [key, value] of Object.entries(hub)) {
    lines.push(`${key} = ${typeof value === "string" ? `"${value}"` : value}`);
  }
  writeFileSync(join(root, "config.toml"), lines.join("\n") + "\n");
  return root;
}

async function waitForHub(baseURL, proc, log) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`hub exited early (${proc.exitCode}):\n${log.join("")}`);
    }
    try {
      // 401 also proves it is listening — a guarded hub answers nothing else.
      const res = await fetch(baseURL + "/api/engines");
      if (res.status === 200 || res.status === 401) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`hub did not start:\n${log.join("")}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Write `count` history rows straight into the hub database. */
export function seedHistory(root, count) {
  const data = join(root, "data");
  mkdirSync(join(data, "audio"), { recursive: true });
  const script = `
import datetime, sqlite3, sys
from tts_hub.db import DB
db = DB(sys.argv[1])
base = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)
for i in range(${count}):
    db.execute("INSERT INTO history (id, created_at, engine, text, path,"
               " duration, format) VALUES (?,?,?,?,?,?,?)",
               (f"seed{i:04d}", (base + datetime.timedelta(minutes=i)).isoformat(),
                "fake", f"Seeded line {i}", sys.argv[2] + f"/seed{i:04d}.wav", 1.0, "wav"))
`;
  const result = spawnSync(join(HUB_DIR, ".venv", "bin", "python"),
                           ["-c", script, join(data, "hub.db"), join(data, "audio")],
                           { cwd: HUB_DIR, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`seeding failed: ${result.stderr}`);
}

/** Start a hub on a free port; returns { baseURL, root, stop() }. */
export async function startHub(options = {}) {
  const port = await freePort();
  const root = makeRoot({ ...options, hub: { ...options.hub, port } });
  if (options.history) seedHistory(root, options.history);
  const log = [];
  const proc = spawn(
    join(HUB_DIR, ".venv", "bin", "python"),
    ["-c", "from tts_hub.main import main; main()"],
    { cwd: HUB_DIR, env: { ...process.env, TTS_HUB_ROOT: root, PYTHONUNBUFFERED: "1" } },
  );
  proc.stdout.on("data", d => log.push(String(d)));
  proc.stderr.on("data", d => log.push(String(d)));

  const baseURL = `http://127.0.0.1:${port}`;
  await waitForHub(baseURL, proc, log);
  return {
    baseURL, root, log,
    async stop() {
      proc.kill("SIGTERM");
      await new Promise(r => proc.once("exit", r));
    },
  };
}
