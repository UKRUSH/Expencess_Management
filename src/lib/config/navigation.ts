/**
 * Navigation model (spec §3.1, §3.2).
 * Desktop: sidebar with all sections. Mobile: bottom bar Home / History /
 * Reports / More, with Accounts, Categories and Settings under More.
 *
 * Hiding a link is never access control: every route and API authorizes on
 * the server (spec §2).
 */
import {
  ChartColumn,
  Ellipsis,
  History,
  House,
  Settings,
  Tags,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** One-line purpose, used on the More screen. */
  description: string;
}

export const NAV = {
  dashboard: {
    href: "/dashboard",
    label: "Dashboard",
    icon: House,
    description: "Balance, totals and recent activity",
  },
  history: {
    href: "/transactions",
    label: "History",
    icon: History,
    description: "Search and filter all records",
  },
  accounts: {
    href: "/accounts",
    label: "Accounts",
    icon: Wallet,
    description: "Cash and bank accounts and balances",
  },
  categories: {
    href: "/categories",
    label: "Categories",
    icon: Tags,
    description: "Income and expense categories",
  },
  reports: {
    href: "/reports",
    label: "Reports",
    icon: ChartColumn,
    description: "Monthly, yearly and account reports",
  },
  settings: {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    description: "Profile, appearance and security",
  },
  more: {
    href: "/more",
    label: "More",
    icon: Ellipsis,
    description: "Accounts, categories and settings",
  },
} as const satisfies Record<string, NavItem>;

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/** Desktop sidebar, in labelled groups. */
export const SIDEBAR_GROUPS: readonly NavGroup[] = [
  { label: "Overview", items: [NAV.dashboard, NAV.history, NAV.reports] },
  { label: "Manage", items: [NAV.accounts, NAV.categories, NAV.settings] },
];

/** Desktop sidebar order (all groups, flattened). */
export const SIDEBAR_NAV: readonly NavItem[] = SIDEBAR_GROUPS.flatMap((group) => group.items);

/** Mobile bottom bar (exactly four items). */
export const MOBILE_NAV: readonly NavItem[] = [
  { ...NAV.dashboard, label: "Home" },
  NAV.history,
  NAV.reports,
  NAV.more,
];

/** Items listed on the mobile More screen. */
export const MORE_NAV: readonly NavItem[] = [
  NAV.accounts,
  NAV.categories,
  NAV.settings,
];

function matches(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The single active href for a pathname. On mobile (`variant: "mobile"`),
 * sections listed under More highlight the More tab.
 */
export function activeNavHref(
  pathname: string,
  variant: "sidebar" | "mobile",
): string | null {
  const items = variant === "sidebar" ? SIDEBAR_NAV : MOBILE_NAV;
  const direct = items.find((item) => matches(pathname, item.href));
  if (direct) return direct.href;
  if (variant === "mobile" && MORE_NAV.some((item) => matches(pathname, item.href))) {
    return NAV.more.href;
  }
  // Transfers belong to the money-movement history section.
  if (matches(pathname, "/transfers")) return NAV.history.href;
  return null;
}
