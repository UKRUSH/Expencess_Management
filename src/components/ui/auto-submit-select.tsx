"use client";

import type { ComponentProps } from "react";
import { Select } from "@/components/ui/select";

/** A select inside a GET form that submits on change (the form keeps a Show button for no-JS). */
export function AutoSubmitSelect(props: ComponentProps<typeof Select>) {
  return <Select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()} />;
}
