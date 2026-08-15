// Query-string helpers. Endpoints can already carry a token parameter, so
// nothing may assume a bare path when appending its own.
export const withParam = (url, key, value) =>
  url + (url.includes("?") ? "&" : "?") + key + "=" + encodeURIComponent(value);

export const withDownload = (url) => withParam(url, "download", "true");
