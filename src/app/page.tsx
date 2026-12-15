import { redirect } from "next/navigation";

/**
 * Entry route (spec §3.1). src/proxy.ts sends "/" to /dashboard (session
 * cookie present) or /login. This redirect is the fallback; /dashboard then
 * verifies the session and sends signed-out visitors to /login.
 */
export default function Home() {
  redirect("/dashboard");
}
