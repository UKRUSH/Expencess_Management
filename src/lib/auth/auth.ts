import "server-only";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { clientKeyFromHeaders } from "@/lib/auth/client-key";
import { callApi, withDb } from "@/lib/db/transaction";

/**
 * Auth.js (next-auth v5) with email + password (spec §7).
 *
 * - No sign-up: only users provisioned with `npm run db:invite` exist.
 * - Passwords are verified INSIDE the database (api.authenticate): bcrypt,
 *   constant-time for unknown emails, throttled per email and per client.
 * - Sessions are encrypted JWT cookies (AUTH_SECRET) carrying the user id and
 *   session version. Every request re-checks both in the database (see
 *   lib/auth/session.ts), so disabling a user or changing a password ends
 *   all older sessions immediately.
 * - The JWT is never refreshed with a new session version from a client
 *   request. Password changes sign the user out instead (see actions).
 */

/** Thrown when the database reports too many attempts (CLR01). */
class RateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

interface AuthIdentity {
  user_id: string;
  email: string;
  session_version: number;
  display_name: string;
}

const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials, request) {
        const email = typeof credentials.email === "string" ? credentials.email.trim() : "";
        const password = typeof credentials.password === "string" ? credentials.password : "";
        if (!email || !password || email.length > 254 || password.length > 256) return null;

        try {
          const identity = await withDb(null, (db) =>
            callApi<AuthIdentity | null>(db, "authenticate", email, password, clientKeyFromHeaders(request.headers)),
          );
          if (!identity) return null;
          return {
            id: identity.user_id,
            email: identity.email,
            name: identity.display_name || identity.email,
            sessionVersion: identity.session_version,
          };
        } catch (error) {
          if ((error as { code?: string }).code === "CLR01") throw new RateLimitedSignin();
          throw error;
        }
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS, updateAge: 24 * 60 * 60 },
  logger: {
    error(error) {
      // Wrong passwords are expected (and counted/throttled in the database):
      // no stack traces for them. Never log credentials (spec §14).
      if (error.name === "CredentialsSignin" || (error as { type?: string }).type === "CredentialsSignin") return;
      console.error(`[auth] ${error.name}: ${error.message}`);
    },
  },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    jwt({ token, user }) {
      // Only at sign-in. Client-triggered "update" requests are ignored on purpose.
      if (user) {
        token.uid = user.id;
        token.sv = user.sessionVersion;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) session.user.id = token.uid;
      session.sessionVersion = token.sv;
      return session;
    },
  },
});
