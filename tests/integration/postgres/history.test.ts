/**
 * Part 8: dashboard summary and unified history on real PostgreSQL 18.7
 * through a real app login (RLS on). Seed reconciliation (§6/§16), summary =
 * TypeScript engine on random ledgers, cursor pagination stability, random
 * filter combinations against a reference filter, search escaping, access.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { startEmbeddedPostgres } from "../../../scripts/db/embedded.mjs";
import type { CurrentUser } from "@/lib/auth/identity";
import { closePool } from "@/lib/db/client";
import { classifyDbError } from "@/lib/db/errors";
import { addDays } from "@/lib/dates";
import { type LedgerRecords, periodSummary } from "@/lib/finance/balance-engine";
import { historyTotals, InvalidCursorError, likePattern, listHistory } from "@/lib/finance/history";
import { getLedgerSummary } from "@/lib/finance/summary";
import type { HistoryFilters } from "@/lib/validation/history";
import type { Activity } from "@/types/domain";

let stop: () => Promise<void>;
let owner: pg.Client;
let today: string;
let SEED_OWNER: CurrentUser;
const A: CurrentUser = { id: crypto.randomUUID(), email: "a@example.test", displayName: "A", sessionVersion: 1 };
const B: CurrentUser = { id: crypto.randomUUID(), email: "b@example.test", displayName: "B", sessionVersion: 1 };
const PERSONAL = "10000000-0000-4000-8000-000000000001";
const PARISH = "10000000-0000-4000-8000-000000000002";
const lkr = (n: number) => BigInt(n) * 100n;

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return classifyDbError(error);
  }
  throw new Error("expected an error");
}

/** Small deterministic PRNG (mulberry32). */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeAll(async () => {
  const started = await startEmbeddedPostgres();
  stop = started.stop;
  owner = new pg.Client({ connectionString: started.url });
  await owner.connect();
  await owner.query(readFileSync("db/seed.sql", "utf8"));
  const password = crypto.randomUUID();
  await owner.query(`create role clergy_app_login login password '${password}'`);
  await owner.query("grant clergy_app to clergy_app_login with inherit true, set true");
  const url = new URL(started.url);
  url.username = "clergy_app_login";
  url.password = password;
  process.env.DATABASE_URL = url.toString();

  const seedOwner = (await owner.query<{ id: string; session_version: number }>(
    "select id, session_version from public.app_users where email = 'owner@example.test'")).rows[0]!;
  SEED_OWNER = { id: seedOwner.id, email: "owner@example.test", displayName: "Owner", sessionVersion: seedOwner.session_version };
  for (const u of [A, B]) await owner.query("select private.provision_user($1, $2, $3)", [u.id, u.email, u.displayName]);
  today = (await owner.query<{ d: string }>("select to_char((now() at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
}, 180_000);

afterAll(async () => {
  await closePool();
  await owner?.end();
  await stop?.();
}, 60_000);

// -----------------------------------------------------------------------------
describe("dashboard summary reproduces the §6/§16 dataset exactly", () => {
  it("Parish, November 2026: 10,000 + 80,000 - 35,000 = 55,000", async () => {
    const s = await getLedgerSummary(SEED_OWNER, PARISH, "2026-11-01", "2026-11-30");
    expect(s).toMatchObject({
      from: "2026-11-01", to: "2026-11-30", asOf: "2026-11-30", granularity: "day",
      openingBalanceMinor: lkr(10_000), openingMovementsMinor: 0n,
      incomeMinor: lkr(80_000), expenseMinor: lkr(35_000), netMinor: lkr(45_000), closingBalanceMinor: lkr(55_000),
    });
    expect(s.trend).toHaveLength(30);
    expect(s.trend.reduce((sum, p) => sum + p.incomeMinor, 0n)).toBe(s.incomeMinor);
    expect(s.trend.reduce((sum, p) => sum + p.expenseMinor, 0n)).toBe(s.expenseMinor);
    const byKind = (kind: string) => s.categories.filter((c) => c.kind === kind).reduce((sum, c) => sum + c.totalMinor, 0n);
    expect(byKind("income")).toBe(s.incomeMinor);
    expect(byKind("expense")).toBe(s.expenseMinor);
  });

  it("Personal, November 2026: the new bank account's 5,000 is an opening movement, not income", async () => {
    const s = await getLedgerSummary(SEED_OWNER, PERSONAL, "2026-11-01", "2026-11-30");
    expect(s).toMatchObject({
      openingBalanceMinor: lkr(10_000), openingMovementsMinor: lkr(5_000), incomeMinor: lkr(25_000),
      netMinor: lkr(16_500), closingBalanceMinor: lkr(31_500),
    });
    expect(s.closingBalanceMinor).toBe(s.openingBalanceMinor + s.openingMovementsMinor + s.netMinor);
  });

  it("long periods group by calendar month; an open period closes as of today", async () => {
    const s = await getLedgerSummary(SEED_OWNER, PARISH, "2026-01-01", "2026-12-31");
    expect(s.granularity).toBe("month");
    expect(s.asOf).toBe(today < "2026-12-31" ? today : "2026-12-31");
    expect(s.trend[0]!.bucket).toBe("2026-01-01");
    expect(s.trend.find((p) => p.bucket === "2026-11-01")).toMatchObject({ incomeMinor: lkr(80_000), expenseMinor: lkr(35_000) });
  });

  it("refuses bad periods with the right field, and other people's ledgers", async () => {
    expect(await failure(getLedgerSummary(SEED_OWNER, PARISH, addDays(today, 1), addDays(today, 5)))).toMatchObject({ field: "from" });
    expect(await failure(getLedgerSummary(SEED_OWNER, PARISH, "2026-11-30", "2026-11-01"))).toMatchObject({ field: "to" });
    expect(await failure(getLedgerSummary(SEED_OWNER, PARISH, "2010-01-01", "2026-11-01"))).toMatchObject({ field: "to" });
    expect((await failure(getLedgerSummary(B, PARISH, "2026-11-01", "2026-11-30"))).status).toBe(404);
  });
});

// -----------------------------------------------------------------------------
describe("property: database summary matches the TypeScript engine", () => {
  it("for random ledgers and random periods (seeded)", async () => {
    const rand = prng(8_2026);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const pick = <T>(items: T[]) => items[int(0, items.length - 1)]!;
    const later = (a: string, b: string) => (a > b ? a : b);

    for (let round = 0; round < 12; round++) {
      const ledgerId = (await owner.query<{ id: string }>("select private.create_ledger($1, 'parish') as id", [`S${round}`])).rows[0]!.id;
      await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledgerId, A.id]);
      const cats = await owner.query<{ id: string; kind: "income" | "expense" }>(
        "insert into public.categories (ledger_id, name, kind) values ($1, 'In', 'income'), ($1, 'Out', 'expense'), ($1, 'Out 2', 'expense') returning id, kind",
        [ledgerId]);
      const records: LedgerRecords = { accounts: [], flows: [], transfers: [] };
      for (let i = int(1, 3); i > 0; i--) {
        const opening = BigInt(int(-1_000_000, 9_000_000));
        const openingDate = addDays(today, -int(0, 400));
        const { id } = (await owner.query<{ id: string }>(
          "insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date) values ($1, $2, 'cash', $3, $4) returning id",
          [ledgerId, `A${i}`, opening.toString(), openingDate])).rows[0]!;
        records.accounts.push({ id, openingBalanceMinor: opening, openingDate });
      }
      const span = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000);
      for (let i = int(5, 40); i > 0; i--) {
        const account = pick(records.accounts);
        const category = pick(cats.rows);
        const date = addDays(today, -int(0, span(account.openingDate)));
        const status = rand() < 0.15 ? "void" : "posted";
        const amountMinor = BigInt(int(1, 5_000_000));
        await owner.query(
          `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date,
             category_name_snapshot, status, void_reason, voided_at, voided_by, created_by, client_request_id)
           values ($1, $2, $3, $4, $5, $6, 'x', $7, case when $7 = 'void' then 'test' end,
                   case when $7 = 'void' then now() end, case when $7 = 'void' then $8::uuid end, $8, gen_random_uuid())`,
          [ledgerId, account.id, category.id, category.kind, amountMinor.toString(), date, status, A.id]);
        records.flows.push({ accountId: account.id, type: category.kind, amountMinor, date, status });
      }
      if (records.accounts.length > 1) {
        for (let i = int(0, 6); i > 0; i--) {
          const from = pick(records.accounts);
          const to = pick(records.accounts.filter((a) => a.id !== from.id));
          const date = addDays(today, -int(0, span(later(from.openingDate, to.openingDate))));
          const amountMinor = BigInt(int(1, 3_000_000));
          await owner.query(
            `insert into public.transfers (ledger_id, from_account_id, to_account_id, amount_minor, transfer_date, created_by, client_request_id)
             values ($1, $2, $3, $4, $5, $6, gen_random_uuid())`,
            [ledgerId, from.id, to.id, amountMinor.toString(), date, A.id]);
          records.transfers.push({ fromAccountId: from.id, toAccountId: to.id, amountMinor, date, status: "posted" });
        }
      }

      for (let k = 0; k < 4; k++) {
        const from = addDays(today, -int(0, 420));
        const to = addDays(from, int(0, 500));
        const s = await getLedgerSummary(A, ledgerId, from, to);
        const ts = periodSummary(records, from, to < today ? to : today);
        const context = `round ${round}, ${from}..${to}`;
        expect(s.openingBalanceMinor, context).toBe(ts.openingBalance);
        expect(s.incomeMinor, context).toBe(ts.income);
        expect(s.expenseMinor, context).toBe(ts.expense);
        expect(s.netMinor, context).toBe(ts.netCashFlow);
        expect(s.closingBalanceMinor, context).toBe(ts.closingBalance);
        // Accounts opening after today can't exist, so the TS period (clamped) and SQL agree on movements.
        expect(s.openingMovementsMinor, context).toBe(ts.openingMovements);
        expect(s.closingBalanceMinor, context).toBe(s.openingBalanceMinor + s.openingMovementsMinor + s.netMinor);
        expect(s.trend.reduce((sum, p) => sum + p.incomeMinor, 0n), context).toBe(s.incomeMinor);
        expect(s.trend.reduce((sum, p) => sum + p.expenseMinor, 0n), context).toBe(s.expenseMinor);
      }
    }
  }, 120_000);
});

// -----------------------------------------------------------------------------
interface Rec {
  kind: "transaction" | "transfer";
  id: string;
  date: string;
  createdAt: string;
  flow: "income" | "expense" | "transfer";
  accounts: string[];
  categoryId: string | null;
  amountMinor: bigint;
  status: "posted" | "void";
  text: string[];
}

describe("unified history", () => {
  let ledger: string;
  let accounts: string[];
  let categories: { id: string; kind: "income" | "expense" }[];
  const recs: Rec[] = [];

  const order = (a: Rec, b: Rec) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : a.id < b.id ? 1 : -1;

  async function pageAll(filters: HistoryFilters, limit: number) {
    const seen: Activity[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 200; guard++) {
      const page = await listHistory(A, ledger, filters, { cursor, limit });
      seen.push(...page.items);
      if (!page.nextCursor) return seen;
      cursor = page.nextCursor;
    }
    throw new Error("pagination did not end");
  }

  beforeAll(async () => {
    ledger = (await owner.query<{ id: string }>("select private.create_ledger('History', 'parish') as id")).rows[0]!.id;
    await owner.query("select private.grant_ledger_role($1, $2, 'owner')", [ledger, A.id]);
    accounts = (await owner.query<{ id: string }>(
      `insert into public.accounts (ledger_id, name, type, opening_balance_minor, opening_date)
       select $1, 'Acc ' || g, 'cash', 0, date '2026-01-01' from generate_series(1, 3) g returning id`, [ledger])).rows.map((r) => r.id);
    categories = (await owner.query<{ id: string; kind: "income" | "expense" }>(
      `insert into public.categories (ledger_id, name, kind) values
         ($1, 'Offerings', 'income'), ($1, 'Stipend', 'income'), ($1, 'Utilities', 'expense'), ($1, 'Supplies', 'expense')
       returning id, kind`, [ledger])).rows;

    const rand = prng(42);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const pick = <T>(items: T[]) => items[int(0, items.length - 1)]!;
    const words = ["Candles", "Electricity", "Bus fare", "Sunday collection", "Repairs", "100% cash_box", "Flowers"];
    // Few distinct dates and shared created_at values: many exact ties on (date, created_at).
    const stamps = ["2026-06-01T10:00:00.000001Z", "2026-06-01T10:00:00.000002Z", "2026-06-02T08:30:00Z"];
    for (let i = 0; i < 90; i++) {
      const date = `2026-0${int(2, 5)}-${String(int(1, 3)).padStart(2, "0")}`;
      const createdAt = pick(stamps);
      const status = rand() < 0.2 ? "void" : "posted";
      const amountMinor = BigInt(pick([100, 2_500, 2_500, 10_000, 99_999, 500_000]));
      if (rand() < 0.75) {
        const category = pick(categories);
        const account = pick(accounts);
        const title = rand() < 0.6 ? pick(words) : null;
        const notes = rand() < 0.3 ? `note ${pick(words)}` : null;
        const reference = rand() < 0.3 ? `R-${int(1, 99)}` : null;
        const { id } = (await owner.query<{ id: string }>(
          `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date, title, notes, reference,
             category_name_snapshot, status, void_reason, voided_at, voided_by, created_by, client_request_id, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Snap', $10, case when $10 = 'void' then 'test' end,
                   case when $10 = 'void' then now() end, case when $10 = 'void' then $11::uuid end, $11, gen_random_uuid(), $12)
           returning id`,
          [ledger, account, category.id, category.kind, amountMinor.toString(), date, title, notes, reference, status, A.id, createdAt])).rows[0]!;
        recs.push({ kind: "transaction", id, date, createdAt, flow: category.kind, accounts: [account], categoryId: category.id,
          amountMinor, status, text: [title, notes, reference, "Snap"].filter((t): t is string => t !== null) });
      } else {
        const [from, to] = [pick(accounts), pick(accounts)];
        if (from === to) continue;
        const notes = rand() < 0.5 ? `Deposit ${pick(words)}` : null;
        const { id } = (await owner.query<{ id: string }>(
          `insert into public.transfers (ledger_id, from_account_id, to_account_id, amount_minor, transfer_date, notes, status,
             void_reason, voided_at, voided_by, created_by, client_request_id, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, case when $7 = 'void' then 'test' end, case when $7 = 'void' then now() end,
                   case when $7 = 'void' then $8::uuid end, $8, gen_random_uuid(), $9) returning id`,
          [ledger, from, to, amountMinor.toString(), date, notes, status, A.id, createdAt])).rows[0]!;
        recs.push({ kind: "transfer", id, date, createdAt, flow: "transfer", accounts: [from, to], categoryId: null,
          amountMinor, status, text: notes ? [notes] : [] });
      }
    }
    // Normalize created_at to the database's own text form for exact ordering.
    for (const r of recs) r.createdAt = new Date(r.createdAt).toISOString().replace("Z", "") + (r.createdAt.match(/\.(\d{6})Z$/)?.[1]?.slice(3) ?? "000") + "Z";
  }, 60_000);

  it("pages through everything in (date, created_at, id) order, without gaps or repeats, at any page size", async () => {
    const expected = [...recs].sort(order).map((r) => r.id);
    for (const limit of [1, 7, 25, 100]) {
      const ids = (await pageAll({}, limit)).map((a) => a.item.id);
      expect(ids, `limit ${limit}`).toEqual(expected);
    }
  });

  it("records added while paging never repeat or shift pages already seen", async () => {
    const first = await listHistory(A, ledger, {}, { limit: 20 });
    // A new newest record and a new record tied with the cursor's date: both sort before the cursor.
    await owner.query(
      `insert into public.transactions (ledger_id, account_id, category_id, type, amount_minor, transaction_date,
         category_name_snapshot, created_by, client_request_id)
       values ($1, $2, $3, 'income', 777, '2026-05-30', 'Late', $4, gen_random_uuid())`,
      [ledger, accounts[0], categories.find((c) => c.kind === "income")!.id, A.id]);
    const rest: Activity[] = [];
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await listHistory(A, ledger, {}, { cursor, limit: 20 });
      rest.push(...page.items);
      cursor = page.nextCursor;
    }
    const all = [...first.items, ...rest].map((a) => a.item.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual([...recs].sort(order).map((r) => r.id));
    await owner.query("delete from public.transactions where ledger_id = $1 and amount_minor = 777", [ledger]);
  });

  it("matches a reference filter for random filter combinations, with totals over the whole filtered set", async () => {
    const rand = prng(7);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const maybe = <T>(value: () => T) => (rand() < 0.4 ? value() : undefined);
    for (let i = 0; i < 40; i++) {
      const type = maybe(() => (["income", "expense", "transfer"] as const)[int(0, 2)]);
      const f: HistoryFilters = {
        type,
        accountId: maybe(() => accounts[int(0, 2)]!),
        categoryId: type === "transfer" ? undefined : maybe(() => categories[int(0, 3)]!.id),
        status: maybe(() => (["posted", "void"] as const)[int(0, 1)]),
        from: maybe(() => `2026-0${int(2, 4)}-0${int(1, 3)}`),
        to: maybe(() => `2026-0${int(3, 5)}-0${int(1, 3)}`),
        minMinor: maybe(() => BigInt([0, 2_500, 10_000][int(0, 2)]!)),
        maxMinor: maybe(() => BigInt([2_500, 99_999, 500_000][int(0, 2)]!)),
        q: maybe(() => ["cand", "SUNDAY", "R-1", "deposit", "%", "_box", "snap"][int(0, 6)]!),
      };
      for (const key of Object.keys(f) as (keyof HistoryFilters)[]) if (f[key] === undefined) delete f[key];

      const expected = recs
        .filter((r) =>
          (!f.type || r.flow === f.type) &&
          (!f.categoryId || r.categoryId === f.categoryId) &&
          (!f.accountId || r.accounts.includes(f.accountId)) &&
          (!f.status || r.status === f.status) &&
          (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) &&
          (f.minMinor === undefined || r.amountMinor >= f.minMinor) &&
          (f.maxMinor === undefined || r.amountMinor <= f.maxMinor) &&
          (!f.q || r.text.some((t) => t.toLowerCase().includes(f.q!.toLowerCase()))))
        .sort(order);
      const got = await pageAll(f, 9);
      expect(got.map((a) => a.item.id), JSON.stringify(f, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toEqual(expected.map((r) => r.id));

      const totals = await historyTotals(A, ledger, f);
      const sum = (flow: string) => expected.filter((r) => r.flow === flow && r.status === "posted").reduce((s, r) => s + r.amountMinor, 0n);
      expect(totals).toEqual({ count: expected.length, incomeMinor: sum("income"), expenseMinor: sum("expense"), transferMinor: sum("transfer") });
    }
  }, 120_000);

  it("treats % and _ in a search literally", async () => {
    expect(likePattern("100%_\\")).toBe("%100\\%\\_\\\\%");
    const percent = await pageAll({ q: "%" }, 100);
    expect(percent.length).toBeGreaterThan(0);
    for (const a of percent) {
      const text = a.kind === "transaction" ? [a.item.title, a.item.notes, a.item.reference, a.item.categoryName] : [a.item.notes];
      expect(text.some((t) => t?.includes("%"))).toBe(true);
    }
  });

  it("other users see nothing; a malformed cursor is refused", async () => {
    expect((await listHistory(B, ledger)).items).toEqual([]);
    expect(await historyTotals(B, ledger)).toMatchObject({ count: 0 });
    await expect(listHistory(A, ledger, {}, { cursor: "not-a-cursor" })).rejects.toBeInstanceOf(InvalidCursorError);
    await expect(listHistory(A, ledger, {}, { cursor: Buffer.from("2026-01-01|x|y").toString("base64url") })).rejects.toBeInstanceOf(InvalidCursorError);
  });
});
