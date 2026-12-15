/**
 * Application-wide constants. "Clergy Ledger" is a working name (spec §18):
 * change it here when the owner confirms the product name.
 */
export const APP_NAME = "Clergy Ledger";
export const APP_SHORT_NAME = "Ledger";
export const APP_DESCRIPTION =
  "A private, simple ledger for personal and parish finances.";

/** MVP currency is fixed to LKR; no currency conversion (spec §3.3). */
export const CURRENCY_CODE = "LKR" as const;

/** All default dates use this zone, independent of server UTC (spec §15). */
export const APP_TIMEZONE = "Asia/Colombo" as const;

/** Browser storage keys: per-device display preferences only, never financial data. */
export const STORAGE_KEYS = {
  theme: "clergy-ledger.theme",
  sidebar: "clergy-ledger.sidebar",
} as const;
