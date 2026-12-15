import { CircleAlert, CircleCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";

/** Form-level error or notice, announced to screen readers. */
export function FormMessage({ error, notice }: { error?: string | null; notice?: string | null }) {
  if (error) {
    return (
      <Alert variant="destructive" role="alert">
        <CircleAlert aria-hidden="true" />
        <p>{error}</p>
      </Alert>
    );
  }
  if (notice) {
    return (
      <Alert role="status">
        <CircleCheck aria-hidden="true" />
        <p>{notice}</p>
      </Alert>
    );
  }
  return null;
}

/** Field-level error; link it with aria-describedby on the input. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm font-medium text-destructive-text">
      {message}
    </p>
  );
}
