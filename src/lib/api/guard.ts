/**
 * Request checks for cookie-authenticated mutations (spec §7: CSRF/origin
 * controls; never write with GET). Pure, unit-tested.
 */

export const MAX_JSON_BYTES = 16 * 1024;

/**
 * True when a state-changing request comes from this site. Browsers send
 * Origin on cross-site POST/PATCH; Sec-Fetch-Site is the fallback. A request
 * with neither is refused (the cookie session is browser-only).
 */
export function isSameOrigin(request: Request, allowedOrigins: readonly string[] = []): boolean {
  const own = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (origin) return origin === own || allowedOrigins.includes(origin);
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export type JsonBody = { ok: true; value: unknown } | { ok: false; message: string };

/** Reads a JSON body with a size limit and content-type check. */
export async function readJsonBody(request: Request, maxBytes = MAX_JSON_BYTES): Promise<JsonBody> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return { ok: false, message: "Send a JSON body (Content-Type: application/json)." };
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return { ok: false, message: "Request body is too large." };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, message: "Request body is too large." };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, message: "Request body is not valid JSON." };
  }
}
