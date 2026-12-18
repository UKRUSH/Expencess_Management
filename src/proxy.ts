import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic routing only (spec §7: "a convenience, not the only
 * protection"). It checks whether a session COOKIE is present; it does not
 * verify it. Real verification happens in the protected layout, in every
 * page/action/route, and in the database (RLS + session version).
 */

const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/accept-invite"];
/** Public PWA files (spec §8): needed before sign-in (install, offline page). They hold no private data. */
const PUBLIC_FILES = ["/sw.js", "/manifest.webmanifest", "/offline.html"];
const SESSION_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

function isPublic(pathname: string): boolean {
  if (PUBLIC_FILES.includes(pathname) || pathname.startsWith("/icons/")) return true;
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSessionCookie = request.cookies.getAll().some((c) => SESSION_COOKIE.test(c.name));

  if (pathname === "/") {
    return NextResponse.redirect(new URL(hasSessionCookie ? "/dashboard" : "/login", request.url));
  }
  if (pathname.startsWith("/api/auth/") || isPublic(pathname)) {
    return NextResponse.next();
  }
  if (!hasSessionCookie) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Sign in required." } },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except Next.js internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt|xml)$).*)"],
};
