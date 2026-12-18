import { ArrowRight, Coins, Landmark, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { AccountType } from "@/types/domain";

const ICONS: Record<AccountType, LucideIcon> = { cash: Wallet, bank: Landmark, other: Coins };

export interface HeroAccount {
  id: string;
  name: string;
  type: AccountType;
  balanceMinor: bigint;
}

/**
 * The one hero figure (dataviz: exactly one per view, >= 48px, same sans,
 * proportional digits): today's ledger balance, with each account as a pill.
 */
export function BalanceHero({ totalMinor, accounts }: { totalMinor: bigint; accounts: HeroAccount[] }) {
  const shown = accounts.slice(0, 4);
  const more = accounts.length - shown.length;
  return (
    // No aria-label: the visible text is the name (WCAG 2.5.3 label in name).
    <Link href="/accounts"
      className="dash-hero dash-lift group flex h-full flex-col justify-between gap-6 rounded-2xl p-5 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Current balance</p>
          <p className="mt-1 break-words font-bold leading-tight">
            <span className="text-2xl">LKR </span>
            <span className="text-4xl tracking-tight sm:text-5xl">{formatMoney(totalMinor, { showCurrency: false })}</span>
          </p>
          <p className="mt-1 text-sm text-white/90">
            Today · {accounts.length === 1 ? "1 account" : `all ${accounts.length} accounts`}
          </p>
        </div>
        <span className="dash-chip size-11 bg-white/15 ring-1 ring-white/25" aria-hidden="true">
          <Wallet className="size-5" />
        </span>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <ul className="flex flex-wrap gap-2" aria-label="Accounts">
          {shown.map((a) => {
            const Icon = ICONS[a.type];
            return (
              <li key={a.id} className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-sm ring-1 ring-white/20">
                <Icon className="size-4" aria-hidden="true" />
                <span className="max-w-40 truncate">{a.name}</span>
                <span className="font-semibold tabular-nums">{formatMoney(a.balanceMinor)}</span>
              </li>
            );
          })}
          {more > 0 ? <li className="inline-flex items-center rounded-full px-3 py-1.5 text-sm ring-1 ring-white/20">+{more} more</li> : null}
        </ul>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
          View accounts
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
