"use client";

import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { CURRENCY_CODE } from "@/lib/config/app";
import { parseMoneyInput, type ParseMoneyOptions } from "@/lib/money";
import { cn } from "@/lib/utils";

interface AmountInputProps extends Omit<ComponentProps<"input">, "type" | "inputMode" | "onChange"> {
  /** Same rules the server applies (e.g. allowNegative for opening balances). */
  parseOptions?: ParseMoneyOptions;
  /** Server-side error, shown until the value is edited. */
  serverError?: string;
  errorId: string;
  /** Raw text on every change (e.g. for a live overdraft warning). */
  onValueChange?: (value: string) => void;
}

/**
 * Money field (spec §4): decimal keyboard on phones, exact parsing (no
 * floating point), LKR shown alongside. Checked on blur; the server re-checks.
 */
export function AmountInput({
  parseOptions,
  serverError,
  errorId,
  onValueChange,
  className,
  defaultValue,
  ...props
}: AmountInputProps) {
  const [value, setValue] = useState(String(defaultValue ?? ""));
  const [localError, setLocalError] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const error = localError ?? (edited ? null : serverError ?? null);

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm font-semibold text-muted-foreground">
          {CURRENCY_CODE}
        </span>
        <Input
          {...props}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            onValueChange?.(event.target.value);
            setEdited(true);
            setLocalError(null);
          }}
          onBlur={() => {
            if (value.trim() === "") return;
            const result = parseMoneyInput(value, parseOptions);
            setLocalError(result.ok ? null : result.message);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn("pl-14 text-lg font-semibold tabular-nums", className)}
        />
      </div>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
