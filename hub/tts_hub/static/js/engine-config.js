export function envText(env = {}) {
  return Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n");
}

export function parseEnv(text) {
  const env = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

// Preserve the saved override as the baseline. Engine snapshots expose the
// already-merged effective values, so they must never be used as defaults for
// an unchanged Save operation.
export function mergeEngineOverride(current, initial, values, effective) {
  const over = { ...(current || {}) };
  const original = initial || {};
  const originalPort = original.port == null ? "" : String(original.port);
  if (values.port !== originalPort) {
    if (values.port === "") delete over.port;
    else over.port = Number(values.port);
  }

  const originalIdle = original.idle_unload_min ?? effective.idle_unload_min;
  if (Number(values.idle) !== Number(originalIdle))
    over.idle_unload_min = Number(values.idle);

  const originalAuto = original.autostart ?? effective.autostart;
  if (values.auto !== originalAuto) over.autostart = values.auto;

  if (values.env !== envText(original.env)) {
    const env = parseEnv(values.env);
    if (Object.keys(env).length) over.env = env;
    else delete over.env;
  }
  return Object.keys(over).length ? over : null;
}
