export function fmtDur(s) {
  if (!Number.isFinite(s) || s < 0) return "—";
  const whole = Math.floor(s);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}
