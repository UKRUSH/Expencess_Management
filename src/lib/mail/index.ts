import "server-only";

/**
 * Outgoing email (password reset). Provider decision pending (DECISIONS.md):
 *   - RESEND_API_KEY + MAIL_FROM set  -> sent through Resend's HTTP API.
 *   - development without a provider  -> link printed to the server console.
 *   - production without a provider   -> NOT sent; an error is logged WITHOUT
 *     the link (a reset link is a credential and must never reach logs).
 */

export function appUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV !== "production") return "http://localhost:3000";
  // Never derive links from the request Host header (host header injection).
  throw new Error("NEXT_PUBLIC_APP_URL must be set in production.");
}

interface Message {
  to: string;
  subject: string;
  text: string;
}

async function deliver(message: Message, devPreview: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (apiKey && from) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Email provider responded ${response.status}`);
    return;
  }
  if (process.env.NODE_ENV !== "production") {
    console.info(`[dev mail] ${message.subject} for ${message.to}\n  ${devPreview}`);
    return;
  }
  console.error("Email provider is not configured (RESEND_API_KEY, MAIL_FROM); message not sent.");
}

export async function sendPasswordResetEmail(to: string, token: string): Promise<void> {
  const link = `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  await deliver(
    {
      to,
      subject: "Reset your Clergy Ledger password",
      text: [
        "Someone (hopefully you) asked to reset the password for your Clergy Ledger account.",
        "",
        `Choose a new password here (the link works once, for 30 minutes):`,
        link,
        "",
        "If you did not ask for this, you can ignore this email. Your password stays the same.",
      ].join("\n"),
    },
    link,
  );
}
