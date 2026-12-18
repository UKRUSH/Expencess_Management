"use client";

import { type ChangeEvent, useState } from "react";

/**
 * A controlled form field. React 19 resets a `<form action={fn}>` after every
 * action, including one that returned a validation error, which clears
 * uncontrolled (defaultValue) fields. Controlled fields keep what was typed,
 * so a server-side error never throws the user's input away.
 */
export function useField(initial: string) {
  const [value, setValue] = useState(initial);
  return {
    value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValue(event.target.value),
  };
}
