import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTimestamp } from "@/lib/dates";
import { AUDIT_ACTION_LABELS } from "@/lib/finance/audit";
import type { AuditEntry } from "@/types/domain";

/** Who changed what and when, oldest first (spec §4, §5: every change is audited). */
export function AuditTrail({ title, entries }: { title: string; entries: AuditEntry[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-4 border-l border-border pl-4">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1">
              <p className="font-semibold">
                {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                <span className="font-normal text-muted-foreground">
                  {" "}by {entry.actor} · {formatTimestamp(entry.createdAt)}
                </span>
              </p>
              {entry.reason ? <p className="text-sm">Reason: {entry.reason}</p> : null}
              {entry.changes.length > 0 ? (
                <ul className="text-sm text-muted-foreground">
                  {entry.changes.map((c) => (
                    <li key={c.field}>
                      {c.field}: {c.before} → <span className="text-foreground">{c.after}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
