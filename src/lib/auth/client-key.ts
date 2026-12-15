/**
 * Best-effort client identifier for throttling sign-in and reset requests.
 * On Vercel, x-forwarded-for is set by the platform. Elsewhere it can be
 * spoofed; per-email throttling (in the database) still applies regardless.
 */
export function clientKeyFromHeaders(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || headers.get("x-real-ip")?.trim() || "";
  // Keep only characters valid in IPv4/IPv6 text to bound what is hashed and stored.
  const cleaned = candidate.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 45);
  return cleaned || "unknown";
}
