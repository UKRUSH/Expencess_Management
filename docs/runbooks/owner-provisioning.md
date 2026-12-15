# Runbook: giving someone access (invite-only)

Clergy Ledger has no public sign-up (spec §2, §7). Only a trusted administrator can
create accounts, using the database **owner** connection on their own computer. The app
itself can never create users or grant access.

## Before you start

- `.env.local` contains `DATABASE_OWNER_URL` for the **production** branch. It is the owner
  login, so keep it off shared machines.
- `NEXT_PUBLIC_APP_URL` is set to the real site address (for example
  `https://ledger.example.org`), because it becomes part of the invitation link.
- Migrations are current: `npm run db:status` shows everything `applied`.

## 1. Invite the Father, with his two ledgers

```bash
npm run db:invite -- father@example.org "Fr. Anthony Perera" --with-ledgers
```

This creates his user, a **Personal** and a **Parish** ledger he owns (spec §5), and prints
a link:

```
https://ledger.example.org/accept-invite?token=…64 hex characters…
```

- Send the link **privately**, for example by WhatsApp or SMS directly to him. Anyone with the
  link can set the password.
- It works **once** and expires after **7 days**.
- He opens it, chooses a password (12+ characters), then signs in.

Leave out `--with-ledgers` if the ledgers should be set up differently. Then, as the owner:

```sql
select private.create_ledger('Parish', 'parish');                      -- returns the ledger id
select private.grant_ledger_role('<ledger id>', '<user id>', 'owner');
```

## 2. The link expired or was lost

```bash
npm run db:invite -- --reissue father@example.org
```

The old link stops working immediately.

## 3. He forgot his password

He uses **Forgot password?** on the sign-in page. The reset email needs an email provider
(`RESEND_API_KEY` and `MAIL_FROM`). Until one is configured, issue a new invitation link
(step 2) instead. Setting a password from it works the same way.

## 4. Remove access (lost phone, left the parish)

As the owner (Neon SQL editor or `psql`):

```sql
select private.set_user_disabled(id, true) from public.app_users where email = 'father@example.org';
```

Every session ends immediately. Users are never deleted: the audit trail and financial
records keep their history. To restore access, run `set_user_disabled(id, false)` and then
`--reissue` a link.

A user who still has access but suspects a lost device can use **Settings > Sign out on all
devices** themselves.

## 5. Check the audit trail

```sql
select created_at, action, after_data->>'event' as event
from public.audit_logs
where entity_type = 'app_user'
  and entity_id = (select id from public.app_users where email = 'father@example.org')
order by id;
```

Provisioning rows have `actor_id` null (trusted provisioning). Password hashes and tokens
are never written to the audit log.
