import { ArrowLeftRight, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** "Add income" / "Add expense" / "Transfer", kept near the top of key screens (spec §3.2). */
export function QuickAddButtons() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:flex">
      <Link href="/transactions/new?type=income" className={buttonVariants({ size: "lg" })}>
        <Plus aria-hidden="true" />
        Add income
      </Link>
      <Link href="/transactions/new?type=expense" className={buttonVariants({ size: "lg", variant: "secondary" })}>
        <Minus aria-hidden="true" />
        Add expense
      </Link>
      <Link href="/transfers/new" className={`${buttonVariants({ size: "lg", variant: "outline" })} col-span-2 sm:col-span-1`}>
        <ArrowLeftRight aria-hidden="true" />
        Transfer
      </Link>
    </div>
  );
}
