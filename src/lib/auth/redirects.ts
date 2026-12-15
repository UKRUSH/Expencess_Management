/**
 * Open-redirect protection (spec §7). Only same-site absolute paths are
 * allowed as post-login destinations; everything else falls back.
 */
export function safeRedirectPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return fallback;
  // Must be a path on this site: "/x", never "//host", "/\host" or "scheme:".
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, "https://clergy-ledger.invalid");
    if (parsed.origin !== "https://clergy-ledger.invalid") return fallback;
    // Never send people back into the auth screens or API after sign-in.
    if (/^\/(login|forgot-password|reset-password|accept-invite|api)(\/|$)/.test(parsed.pathname)) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
