// Single import point: htm-bound h plus commonly used hooks/signals.
import { h, render } from "preact";
import htm from "htm";

export const html = htm.bind(h);
export { render };
export { useState, useEffect, useRef, useMemo } from "preact/hooks";
export { signal, effect } from "@preact/signals";
