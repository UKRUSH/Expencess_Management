/**
 * Trusted provisioning (spec §2): invite a person and print their one-time
 * link. Run by an administrator with DATABASE_OWNER_URL; never by the app.
 *
 *   npm run db:invite -- father@example.com "Father Name"
 *   npm run db:invite -- father@example.com "Father Name" --with-ledgers
 *        also creates Personal + Parish ledgers owned by them (spec §5:
 *        only when provisioning is confirmed)
 *   npm run db:invite -- --reissue father@example.com
 *        new link for an existing user (the old link stops working)
 *
 * The link is valid for 7 days and works once. Send it privately.
 */
import { pathToFileURL } from "node:url";
import { connectOwner, describeTarget, ownerUrl } from "./connect.mjs";
import { readEnvValue } from "./env-file.mjs";

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? readEnvValue("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000")
    .replace(/\/+$/, "");
}

async function main() {
  const args = process.argv.slice(2);
  const reissue = args.includes("--reissue");
  const withLedgers = args.includes("--with-ledgers");
  const [email, displayName = ""] = args.filter((a) => !a.startsWith("--"));
  if (!email || !email.includes("@")) {
    throw new Error('Usage: npm run db:invite -- <email> "<Display name>" [--with-ledgers] | --reissue <email>');
  }

  console.log(`Target: ${describeTarget(ownerUrl())}`);
  const client = await connectOwner();
  let token;
  try {
    await client.query("begin");
    if (reissue) {
      const user = (await client.query("select id from public.app_users where email = lower(trim($1))", [email])).rows[0];
      if (!user) throw new Error(`No user with email ${email}.`);
      token = (await client.query("select private.reissue_invite($1) as t", [user.id])).rows[0].t;
    } else {
      const invite = (await client.query("select private.invite_user($1, $2) as r", [email, displayName])).rows[0].r;
      token = invite.invite_token;
      if (withLedgers) {
        for (const [name, kind] of [["Personal", "personal"], ["Parish", "parish"]]) {
          const ledgerId = (await client.query("select private.create_ledger($1, $2) as id", [name, kind])).rows[0].id;
          await client.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerId, invite.user_id]);
        }
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  console.log(`\n${reissue ? "New invitation link" : "Invitation created"} for ${email.trim().toLowerCase()}${withLedgers ? " (with Personal and Parish ledgers)" : ""}.`);
  console.log("Send this link privately. It works once and expires in 7 days:\n");
  console.log(`  ${appUrl()}/accept-invite?token=${token}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}
